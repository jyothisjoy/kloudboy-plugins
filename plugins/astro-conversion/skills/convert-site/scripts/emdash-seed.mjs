#!/usr/bin/env node
// Turn a WordPress MCP dump (capture/wp-mcp/, written by capture-site's wp-mcp.mjs --content) into
// the files an EmDash site imports on first start: seed/seed.json (the hotel content model, every
// published post in every language with its translations linked, menus, redirects, settings),
// seed/seo.json (SEO titles, descriptions, canonicals and noindex, which a seed cannot carry;
// scripts/apply-seo.mjs writes them after the seed), src/emdash-routes.json (locales and the URL
// prefix of each collection, plus the exact path of every imported entry whose URL the prefix
// does not give) and emdash-import-report.json (counts and everything left out, with the reason).
// Reads only local files. Exit 0 written, 2 usage error or missing input.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assertNodeVersion } from './lib/node-version.mjs';
import { elementorFormToEmdash } from './lib/emdash-forms.mjs';
import { collectionForType, extractFields, HOTEL_COLLECTIONS, seedCollection } from './lib/emdash-hotel.mjs';

const HELP = `Usage: node emdash-seed.mjs --capture <dir> --out <site dir> [options]

Reads <capture>/wp-mcp/ (from wp-mcp.mjs --content) and writes, under <site dir>:
  seed/seed.json            the EmDash seed: collections, content in every language, menus,
                            redirects, settings
  seed/seo.json             per-entry SEO fields, applied by scripts/apply-seo.mjs after the seed
  seed/forms.json           the Elementor forms as EmDash forms, applied by scripts/apply-forms.mjs
  src/emdash-routes.json    locales, each collection's URL prefix, and exact paths kept from WordPress
  emdash-import-report.json counts, and every post, menu item or redirect left out, with the reason

Options:
  --capture <dir>       the capture folder holding wp-mcp/ (required)
  --out <dir>           the EmDash site folder (required)
  --skip-types <a,b>    WordPress post types not imported
  --site-text <file>    JSON { "<key>": { "<locale>": "<text>" } } added to the Site text collection
  --help                show this help

Exit codes: 0 written, 2 usage error or missing input.`;

class UsageError extends Error {}

const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
const bareHost = (h) => h.toLowerCase().replace(/^www\./, '');
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// The path of a URL on the site (www or not), or null for another host.
export function localPath(url, origin) {
  try {
    const u = new URL(url, origin);
    if (bareHost(u.host) !== bareHost(new URL(origin).host)) return null;
    return u.pathname;
  } catch {
    return null;
  }
}

const literal = (s) => (typeof s === 'string' && s.trim() && !s.includes('%') ? s.trim() : null);

// SEO fields worth storing: those that differ from what EmDash derives on its own.
export function seoFrom(record, { title, url }) {
  if (!record) return null;
  const e = record.effective ?? {};
  const s = record.seo ?? {};
  const out = {};
  const t = literal(e.title_template) ?? literal(s.title);
  if (t && t !== title) out.title = t.slice(0, 200);
  const d = literal(e.description_template) ?? literal(s.description);
  if (d) out.description = d.slice(0, 500);
  const robots = [...(e.robots ?? []), ...(s.robots ?? [])];
  if (robots.includes('noindex')) out.noIndex = true;
  const canonical = literal(e.canonical_url) ?? literal(s.canonical_url);
  if (canonical && url && canonical.replace(/\/$/, '') !== url.replace(/\/$/, '')) out.canonical = canonical;
  const image = literal(s.facebook_image);
  if (image) out.image = image;
  return Object.keys(out).length ? out : null;
}

function localesFrom(languages, settings) {
  const list = Array.isArray(languages?.languages) ? languages.languages : [];
  if (list.length) {
    const def = languages.default_language ?? list.find((l) => l.is_default)?.slug ?? list[0].slug;
    return {
      defaultLocale: def,
      locales: list.map((l) => ({ code: l.slug, name: l.name, rtl: Boolean(l.is_rtl) })),
    };
  }
  const code = (settings?.settings?.WPLANG || 'en').split('_')[0].toLowerCase() || 'en';
  return { defaultLocale: code, locales: [{ code, name: code, rtl: ['ar', 'he', 'fa', 'ur'].includes(code) }] };
}

const majority = (values) => {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0];
};

export function buildSeed({ dump, origin, skipTypes = [], siteText = null }) {
  const { posts = {}, content = {}, media = [], seo = {}, redirects = [], menus = [], languages = null, settings = null, status = null, forms = null } = dump;
  const { defaultLocale, locales } = localesFrom(languages, settings);
  const localeCodes = new Set(locales.map((l) => l.code));
  const report = { imported: {}, skipped: [], review: [], media: { referenced: 0, missing: 0 }, seo: 0, menus: 0, redirects: { imported: 0, skipped: [] }, forms: { imported: 0, onPages: 0, inLayouts: [], notes: [], unsupported: [] } };

  const mediaById = new Map(media.map((m) => [Number(m.attachment_id ?? m.id), m]));
  const mediaByUrl = new Map(media.map((m) => [m.url, m]));
  const mediaValue = (url, alt = '') => {
    if (!url || /^data:/i.test(url)) return null;
    let abs;
    try {
      abs = new URL(url, origin).href;
    } catch {
      return null;
    }
    if (!/^https?:/i.test(abs)) return null;
    const known = mediaByUrl.get(abs);
    const filename = decode(new URL(abs).pathname.split('/').pop() || 'file');
    report.media.referenced += 1;
    const value = { url: abs, filename, alt: (known?.alt_text || alt || '').trim() };
    if (known?.caption) value.caption = known.caption.replace(/<[^>]+>/g, '').trim();
    return { $media: value };
  };

  const frontPageId = Number(settings?.settings?.page_on_front) || null;
  const skip = new Set(skipTypes);
  const collections = new Map();
  const entries = new Map();
  const seoRows = [];
  const translated = new Set();
  const paths = {};
  const prefixes = {};
  const seedIdOf = new Map();

  // First pass: where each post lives and which collection it goes to.
  const planned = [];
  for (const [type, list] of Object.entries(posts)) {
    if (skip.has(type)) {
      report.skipped.push({ type, count: list.length, reason: 'type skipped' });
      continue;
    }
    if (!list.length) continue;
    const c = collectionForType(type);
    collections.set(c.slug, c);
    for (const post of list) {
      const path = localPath(post.link, origin);
      if (!path) {
        report.skipped.push({ type, id: post.id, title: post.title, reason: `link on another host: ${post.link}` });
        continue;
      }
      const locale = post.language && localeCodes.has(post.language) ? post.language : defaultLocale;
      let rest = path;
      if (locale !== defaultLocale && (rest === `/${locale}` || rest.startsWith(`/${locale}/`))) rest = rest.slice(locale.length + 1) || '/';
      planned.push({ type, c, post, path, locale, rest });
    }
  }

  // Each collection's URL prefix: the most common folder of its entries.
  for (const [slug, c] of collections) {
    const dirs = planned.filter((p) => p.c.slug === slug && p.rest !== '/').map((p) => p.rest.replace(/[^/]+\/?$/, ''));
    prefixes[slug] = slug === 'pages' ? '/' : majority(dirs) ?? `/${slug}/`;
    if (!prefixes[slug].endsWith('/')) prefixes[slug] += '/';
  }

  const usedSlugs = new Set();
  for (const p of planned) {
    const isHome = p.c.slug === 'pages' && (p.rest === '/' || p.post.id === frontPageId || Object.values(p.post.translations ?? {}).includes(frontPageId));
    const segments = p.rest.split('/').filter(Boolean).map(decode);
    let slug = isHome ? 'home' : (segments[segments.length - 1] ?? decode(p.post.slug ?? String(p.post.id)));
    let n = 2;
    while (usedSlugs.has(`${p.c.slug}|${p.locale}|${slug}`)) slug = `${segments[segments.length - 1] ?? 'item'}-${n++}`;
    usedSlugs.add(`${p.c.slug}|${p.locale}|${slug}`);
    p.slug = slug;
    p.seedId = `${p.c.slug}:${p.post.id}`;
    seedIdOf.set(p.post.id, p);
    const expected = isHome ? '/' : `${prefixes[p.c.slug]}${slug}/`;
    const actual = p.rest.endsWith('/') ? p.rest : `${p.rest}/`;
    if (decode(actual) !== expected) {
      paths[decode(p.path.endsWith('/') ? p.path : `${p.path}/`)] = { collection: p.c.slug, slug, locale: p.locale };
    }
  }

  // Second pass: the entries, sources before their translations.
  for (const p of planned) {
    const { post, c, locale } = p;
    const html = content[p.type]?.[post.id] ?? content[p.type]?.[String(post.id)] ?? '';
    const fields = extractFields(c.slug, html, { mediaFor: mediaValue, keyPrefix: `${post.id}-` });
    const data = { title: decode(post.title ?? '').replace(/&amp;/g, '&').replace(/&#8217;/g, '’').replace(/&#8211;/g, '–') || p.slug };
    const excerpt = String(post.excerpt ?? '').replace(/<[^>]+>/g, '').trim();
    if (excerpt) data.excerpt = excerpt;
    const featured = mediaById.get(Number(post.featured_media));
    if (featured) data.featured_image = mediaValue(featured.url, featured.alt_text);
    else if (post.featured_media) report.media.missing += 1;
    for (const [k, v] of Object.entries(fields)) {
      if (c.fields.some((fd) => fd.slug === k) && v !== undefined && !(Array.isArray(v) && v.length === 0 && k !== 'body')) data[k] = v;
    }
    if (c.fields.some((fd) => fd.slug === 'sort_order')) data.sort_order = Number(post.menu_order) || 0;
    if (!html) report.review.push({ collection: c.slug, slug: p.slug, locale, note: 'no WordPress content: run wp-mcp.mjs with --content' });

    const entry = { id: p.seedId, slug: p.slug, status: 'published', locale, data };
    p.data = data;
    const sourceId = post.translations?.[defaultLocale];
    const source = sourceId !== undefined && sourceId !== post.id ? seedIdOf.get(Number(sourceId)) : null;
    if (locale !== defaultLocale && source && source.c.slug === c.slug) {
      // WordPress can hold two posts in one language for the same source; EmDash allows one.
      const k = `${source.seedId}|${locale}`;
      if (translated.has(k)) report.review.push({ collection: c.slug, slug: p.slug, locale, note: `a second ${locale} translation of ${source.slug} in WordPress; imported unlinked` });
      else {
        translated.add(k);
        entry.translationOf = source.seedId;
        // Values shared by every language (guests, promo code, dates) come from the source when missing here.
        for (const fd of c.fields) {
          if (fd.translatable === false && data[fd.slug] == null && source.data?.[fd.slug] != null) data[fd.slug] = source.data[fd.slug];
        }
      }
    }
    if (!entries.has(c.slug)) entries.set(c.slug, []);
    entries.get(c.slug).push(entry);

    const s = seoFrom(seo[post.id], { title: data.title, url: post.link });
    if (s) seoRows.push({ collection: c.slug, slug: p.slug, locale, ...s });
  }

  // Forms: each Elementor form becomes an EmDash form; one on a page goes at the end of that
  // entry's text, one in a template (footer, popup) is listed for the layout.
  const seedForms = [];
  const formSlugs = new Set();
  const uniqueSlug = (base) => {
    const root = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'form';
    let s = root;
    for (let n = 2; formSlugs.has(s); n += 1) s = `${root}-${n}`;
    formSlugs.add(s);
    return s;
  };
  for (const f of forms?.forms ?? []) {
    const page = seedIdOf.get(Number(f.post_id));
    const where = page ? `${page.c.slug}/${page.locale}/${page.slug}` : `template "${f.template_title ?? f.post_id}"`;
    const label = String(f.settings?.form_name ?? '').trim();
    const generic = !label || /^new form$/i.test(label);
    const title = page ? page.data.title : f.template_title ?? `Template ${f.post_id}`;
    const locale = page?.locale ?? defaultLocale;
    const slug = uniqueSlug(`${generic ? (page ? page.slug : title) : label}${locale !== defaultLocale ? `-${locale}` : ''}`);
    const name = `${generic ? `${title} form` : label}${locale !== defaultLocale ? ` (${locale})` : ''}`;
    const { definition, notes } = elementorFormToEmdash(f.settings, { name, slug, origin });
    for (const note of notes) report.forms.notes.push({ form: slug, where, note });
    if (!definition) continue;
    seedForms.push({ id: slug, data: definition });
    report.forms.imported += 1;
    if (page && page.c.fields.some((fd) => fd.slug === 'body')) {
      page.data.body = [...(Array.isArray(page.data.body) ? page.data.body : []), { _type: 'emdash-form', _key: `form-${f.element_id}`, formId: slug }];
      report.forms.onPages += 1;
    } else {
      report.forms.inLayouts.push({ form: slug, template: f.template_title ?? null, type: f.template_type ?? null, note: 'shown on many pages: place it in the layout' });
    }
  }
  report.forms.unsupported = (forms?.unsupported ?? []).map((u) => ({ post: u.post_id, widget: u.widget_type, reason: u.reason }));

  const content_ = {};
  for (const [slug, list] of entries) {
    content_[slug] = [...list.filter((e) => !e.translationOf), ...list.filter((e) => e.translationOf)];
    report.imported[slug] = list.length;
  }

  if (siteText) {
    const rows = [];
    for (const [key, byLocale] of Object.entries(siteText)) {
      const def = byLocale[defaultLocale] !== undefined ? defaultLocale : Object.keys(byLocale)[0];
      const baseId = `site_text:${key}:${def}`;
      for (const [loc, text] of Object.entries(byLocale).sort(([a], [b]) => (a === def ? -1 : b === def ? 1 : 0))) {
        const e = { id: `site_text:${key}:${loc}`, status: 'published', locale: loc, data: { key, text: String(text) } };
        if (loc !== def) e.translationOf = baseId;
        rows.push(e);
      }
    }
    if (rows.length) content_.site_text = rows;
    report.imported.site_text = rows.length;
  }

  // Menus: one per theme location and language, named for the location, linked across languages.
  const seedMenus = [];
  const menuSources = new Map();
  const toItems = (items) => items.map((it) => {
    const target = it.object_id ? seedIdOf.get(Number(it.object_id)) : null;
    const out = { type: 'custom', label: decode(it.title ?? '').replace(/&amp;/g, '&') };
    if (target && it.type === 'post_type') Object.assign(out, { type: 'page', ref: target.seedId, collection: target.c.slug });
    else {
      const path = localPath(it.url ?? '', origin);
      out.url = path ? path + (new URL(it.url, origin).hash || '') : it.url || '#';
      if (it.object_id && it.type === 'post_type') report.review.push({ menu: it.title, note: `menu item links to post ${it.object_id}, not imported; kept as a link to ${out.url}` });
    }
    if (it.target === '_blank') out.target = '_blank';
    if (it.attr_title) out.titleAttr = it.attr_title;
    if (Array.isArray(it.classes) && it.classes.filter(Boolean).length) out.cssClasses = it.classes.filter(Boolean).join(' ');
    if (Array.isArray(it.children) && it.children.length) out.children = toItems(it.children);
    return out;
  });
  const sorted = [...menus].sort((a, b) => {
    const la = a.language?.assigned_languages?.[0] ?? defaultLocale;
    const lb = b.language?.assigned_languages?.[0] ?? defaultLocale;
    return (la === defaultLocale ? 0 : 1) - (lb === defaultLocale ? 0 : 1);
  });
  for (const m of sorted) {
    const locale = m.language?.assigned_languages?.[0] ?? defaultLocale;
    if (!localeCodes.has(locale)) continue;
    const names = m.locations?.length ? m.locations : [m.slug];
    for (const name of names) {
      const id = `menu:${name}:${locale}`;
      if (seedMenus.some((x) => x.id === id)) continue;
      const menu = { id, name, label: decode(m.name ?? name), locale, items: toItems(m.items ?? []) };
      if (locale !== defaultLocale && menuSources.has(name)) menu.translationOf = menuSources.get(name);
      if (locale === defaultLocale) menuSources.set(name, id);
      seedMenus.push(menu);
    }
  }
  report.menus = seedMenus.length;

  const seedRedirects = [];
  for (const r of redirects) {
    if (r.enabled === false) continue;
    const sources = Array.isArray(r.sources) && r.sources.length ? r.sources : [{ pattern: r.source, comparison: r.match ?? 'exact' }];
    const exact = !r.regex && sources.length === 1 && (sources[0].comparison ?? 'exact') === 'exact';
    const code = [301, 302, 307, 308].includes(Number(r.code)) ? Number(r.code) : 301;
    const dest = r.target ? localPath(r.target, origin) : null;
    if (!exact) {
      report.redirects.skipped.push({ id: r.id, source: sources.map((s) => s.pattern).join(' | '), reason: 'not an exact match (regex or partial): make it a host rule' });
      continue;
    }
    if (!dest) {
      report.redirects.skipped.push({ id: r.id, source: sources[0].pattern, reason: `target is not on this site: ${r.target ?? '(none)'}` });
      continue;
    }
    const raw = String(sources[0].pattern ?? '').trim();
    const source = (raw.startsWith('/') ? raw : `/${raw}`).replace(/^https?:\/\/[^/]+/i, '');
    if (!source || source === dest || /\.\.|\n/.test(source)) continue;
    seedRedirects.push({ source, destination: dest, type: code, enabled: true, groupName: 'WordPress' });
  }
  report.redirects.imported = seedRedirects.length;

  const s = settings?.settings ?? {};
  const seedFile = {
    $schema: 'https://emdashcms.com/seed.schema.json',
    version: '1',
    defaultLocale,
    meta: { name: `${status?.wordpress?.site_name ?? s.blogname ?? 'Site'} (imported from WordPress)`, description: 'Hotel content model with content imported from WordPress.' },
    settings: {
      title: decode(String(status?.wordpress?.site_name ?? s.blogname ?? '')).replace(/&amp;/g, '&') || undefined,
      tagline: s.blogdescription || undefined,
      url: origin,
    },
    collections: [...HOTEL_COLLECTIONS.filter((c) => collections.has(c.slug) || c.slug === 'site_text' || c.slug === 'offers'), ...[...collections.values()].filter((c) => !HOTEL_COLLECTIONS.includes(c))]
      .map((c, i) => ({ ...seedCollection(c, c.routable === false ? null : `${prefixes[c.slug] ?? `/${c.slug}/`}{slug}`), sortOrder: i })),
    content: content_,
    menus: seedMenus,
    redirects: seedRedirects,
  };
  report.seo = seoRows.length;

  const routes = {
    origin,
    defaultLocale,
    locales,
    trailingSlash: 'always',
    collections: Object.fromEntries(seedFile.collections.filter((c) => c.routable).map((c) => [c.slug, { prefix: prefixes[c.slug] ?? `/${c.slug}/` }])),
    home: { collection: 'pages', slug: 'home' },
    paths,
  };
  return { seed: seedFile, seo: seoRows, forms: seedForms, routes, report };
}

export function readDump(captureDir) {
  const dir = join(captureDir, 'wp-mcp');
  if (!existsSync(join(dir, 'posts.json'))) throw new UsageError(`${dir}/posts.json not found: run capture-site's wp-mcp.mjs --content first`);
  const posts = readJson(join(dir, 'posts.json'), {});
  const content = {};
  for (const type of Object.keys(posts)) content[type] = readJson(join(dir, 'content', `${type}.json`), {});
  return {
    posts,
    content,
    media: readJson(join(dir, 'media.json'), []),
    seo: readJson(join(dir, 'seo.json'), {}),
    redirects: readJson(join(dir, 'redirects.json'), []),
    menus: readJson(join(dir, 'menus.json'), []),
    languages: readJson(join(dir, 'languages.json'), null),
    settings: readJson(join(dir, 'site-settings.json'), null),
    status: readJson(join(dir, 'status.json'), null),
    forms: readJson(join(dir, 'forms.json'), null),
    summary: readJson(join(dir, 'summary.json'), {}),
  };
}

function main() {
  assertNodeVersion();
  let opts;
  try {
    ({ values: opts } = parseArgs({
      args: process.argv.slice(2),
      options: { capture: { type: 'string' }, out: { type: 'string' }, 'skip-types': { type: 'string' }, 'site-text': { type: 'string' }, help: { type: 'boolean' } },
    }));
    if (opts.help) return console.log(HELP);
    if (!opts.capture || !opts.out) throw new UsageError('--capture and --out are required');
  } catch (err) {
    console.error(`${err.message}\n\nRun with --help for usage.`);
    process.exit(2);
  }
  let dump;
  try {
    dump = readDump(resolve(opts.capture));
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
  const origin = dump.summary.origin ?? dump.status?.wordpress?.site_url;
  if (!origin) {
    console.error('The dump names no origin (wp-mcp/summary.json): run wp-mcp.mjs again.');
    process.exit(2);
  }
  const siteText = opts['site-text'] ? readJson(resolve(opts['site-text']), null) : null;
  const { seed, seo, forms, routes, report } = buildSeed({ dump, origin, skipTypes: (opts['skip-types'] ?? '').split(',').map((s) => s.trim()).filter(Boolean), siteText });
  const out = resolve(opts.out);
  mkdirSync(join(out, 'seed'), { recursive: true });
  mkdirSync(join(out, 'src'), { recursive: true });
  const write = (file, data) => writeFileSync(join(out, file), `${JSON.stringify(data, null, 2)}\n`);
  write('seed/seed.json', seed);
  write('seed/seo.json', seo);
  write('seed/forms.json', forms);
  write('src/emdash-routes.json', routes);
  write('emdash-import-report.json', report);
  const counts = Object.entries(report.imported).map(([k, v]) => `${v} ${k}`).join(', ');
  console.log(`Seed written to ${join(out, 'seed', 'seed.json')}: ${counts || 'no content'}; ${report.menus} menus, ${report.redirects.imported} redirects, ${report.seo} SEO records, ${report.forms.imported} forms.`);
  if (report.redirects.skipped.length) console.log(`${report.redirects.skipped.length} redirect rule(s) not imported; listed in emdash-import-report.json.`);
  if (report.review.length) console.log(`${report.review.length} item(s) to review; listed in emdash-import-report.json.`);
  if (!Object.values(dump.content).some((m) => Object.keys(m).length)) console.log('No post content in the dump: run wp-mcp.mjs with --content, or the entries import with titles only.');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
