#!/usr/bin/env node
// Builds one import payload per kept content URL (distro contract §4) from the rendered live page
// (runbook §7.3 route B): the content area only, cleaned to plain HTML in a real browser (D3).
//
//   node migrate-extract.mjs [--types post,page,hotel_room] [--limit N] [--delay 500]
//
// Reads docs/url-inventory.csv (action keep), docs/seo-metadata.json and, when present,
// migration/raw/wp/<lang>/<slug>.json (fields read through the WordPress MCP by the main session).
// Each payload carries its language and a translationKey (the old path of its default-language version,
// from the page's hreflang links) so the distro can link translations.
// Writes migration/out/<collection>/<lang>/<slug>.json, migration/raw/live/<type>--<lang>--<slug>.html (gitignored cache),
// migration/raw/assets.json and migration/extract-report.json. Re-runnable: overwrites payloads.
// --limit N takes the first N URLs of each type in each language (setup uses --limit 1). Needs Node 22+ and Chrome/Edge.

import fs from 'node:fs';
import path from 'node:path';
import { launch } from './lib/browser.mjs';
import { parse } from './lib/csv.mjs';

const COLLECTIONS = ['post', 'page', 'hotel', 'hotel_room', 'offer', 'facility', 'hotel_surrounding', 'destination', 'restaurant', 'meeting', 'career'];
const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const state = JSON.parse(fs.readFileSync(path.join('.astro-conversion', 'state.json'), 'utf8'));
const origin = state.site.origin;
const defaultLang = state.scope.defaultLanguage ?? 'en';
const langCodes = Object.keys(state.scope.languages ?? { [defaultLang]: true });
const enabled = COLLECTIONS.filter((c) => c === 'post' || c === 'page' || state.scope.contentTypes?.[c]);
const wanted = flags.types ? flags.types.split(',').filter((t) => enabled.includes(t)) : enabled;
const limit = flags.limit ? Number(flags.limit) : Infinity;
// Distro collection names (contract §4): WordPress post types, except posts and pages.
const COLLECTION_OF = { post: 'posts', page: 'pages' };
// Hierarchical types name their parent (contract §4); reference fields point at a hotel by slug.
const HIERARCHICAL = ['page', 'facility', 'destination'];
const REFERENCES = { selected_hotel: 'hotel' };
const patterns = fs.existsSync('metahotels.config.json') ? JSON.parse(fs.readFileSync('metahotels.config.json', 'utf8')).urlPatterns ?? {} : {};
const prefixLength = (type) => (patterns[type] ? patterns[type].split('/').filter((p) => p && p !== '{slug}').length : type === 'page' ? 0 : 1);
const delay = Number(flags.delay ?? 500);

const seo = JSON.parse(fs.readFileSync(path.join('docs', 'seo-metadata.json'), 'utf8'));
const rows = parse(fs.readFileSync(path.join('docs', 'url-inventory.csv'), 'utf8')).filter((r) => r.action === 'keep');
const queue = wanted.flatMap((t) => {
  const taken = new Map(); // lang -> count
  return rows.filter((r) => r.type === t).filter((r) => {
    const n = taken.get(r.lang) ?? 0;
    taken.set(r.lang, n + 1);
    return n < limit;
  });
});
const skippedTypes = [...new Set(rows.map((r) => r.type))].filter((t) => !COLLECTIONS.includes(t));

for (const d of ['out', 'raw/live', 'raw/wp']) fs.mkdirSync(path.join('migration', d), { recursive: true });

// Runs in the page: picks the content area, removes theme chrome and builder wrappers,
// keeps only content tags and a few attributes, and reports what could not be kept.
const CLEAN = `(() => {
  const ROOTS = ['[data-elementor-type="wp-post"]', '[data-elementor-type="wp-page"]', '.elementor-widget-theme-post-content', '[data-elementor-type="single-post"]', '[data-elementor-type="single-page"]', 'article .entry-content', '.entry-content', 'main', 'body'];
  const root = ROOTS.map(s => document.querySelector(s)).find(Boolean).cloneNode(true);
  const notes = [];
  root.querySelectorAll('script, style, noscript, link, meta, svg, header, footer, nav, form, [data-elementor-type="popup"], [data-elementor-type="header"], [data-elementor-type="footer"], .sharedaddy, .share, .elementor-share-buttons, .elementor-post-navigation, .comments-area, #comments, .elementor-widget-form, .elementor-widget-shortcode iframe[src*="mirai"], .mejs-offscreen, .mejs-controls, .mejs-layers').forEach(e => {
    if (e.matches('form, .elementor-widget-form')) notes.push('form removed (rebuilt by integrate forms)');
    e.remove();
  });
  const KEEP = new Set(['H1','H2','H3','H4','H5','H6','P','UL','OL','LI','A','IMG','FIGURE','FIGCAPTION','BLOCKQUOTE','TABLE','THEAD','TBODY','TR','TH','TD','STRONG','EM','B','I','BR','HR','IFRAME','VIDEO','SOURCE','CODE','PRE','SPAN','SUP','SUB']);
  const ATTRS = { A: ['href', 'title'], IMG: ['src', 'alt', 'width', 'height'], IFRAME: ['src', 'title'], VIDEO: ['src', 'controls', 'poster'], SOURCE: ['src', 'type'], TD: ['colspan', 'rowspan'], TH: ['colspan', 'rowspan'] };
  const images = [];
  const walk = (el) => {
    for (const c of [...el.children]) {
      walk(c);
      if (c.tagName === 'IMG') {
        const src = c.currentSrc || c.getAttribute('data-src') || c.src;
        if (!src || src.startsWith('data:')) { c.remove(); continue; }
        c.setAttribute('src', src); images.push({ src, alt: c.getAttribute('alt') || '' });
      }
      if (c.tagName === 'VIDEO' || c.tagName === 'SOURCE') {
        const src = c.currentSrc || c.getAttribute('src');
        if (src) { c.setAttribute('src', src); images.push({ src, alt: 'video' }); }
      }
      if (c.tagName === 'IFRAME') {
        const src = c.getAttribute('src') || c.getAttribute('data-src') || '';
        const yt = src.match(/youtube(?:-nocookie)?\\.com\\/embed\\/([\\w-]+)/);
        if (yt) c.setAttribute('src', 'https://www.youtube-nocookie.com/embed/' + yt[1]);
        else { notes.push('embed not kept: ' + src); c.replaceWith(Object.assign(document.createElement('p'), { textContent: '' })); continue; }
      }
      if (c.tagName === 'A') {
        const href = c.getAttribute('href') || '';
        if (c.closest('video')) { c.remove(); continue; }
        try {
          const u = new URL(href, location.href);
          // Uploaded files stay absolute so the importer can map them through image-map.csv.
          if (u.origin === location.origin && u.pathname.startsWith('/wp-content/uploads/')) { c.setAttribute('href', u.href); images.push({ src: u.href, alt: 'file' }); }
          else if (u.origin === location.origin) c.setAttribute('href', u.pathname + u.search + u.hash);
        } catch {}
        if (!c.textContent.trim() && !c.querySelector('img')) { c.remove(); continue; }
        if (c.children.length === 1 && c.firstElementChild.tagName === 'IMG' && /\\.(jpe?g|png|webp|gif)$/i.test(href)) { c.replaceWith(c.firstElementChild); continue; }
      }
      if (!KEEP.has(c.tagName) || c.tagName === 'SPAN') { c.replaceWith(...c.childNodes); continue; }
      for (const a of [...c.attributes]) if (!(ATTRS[c.tagName] || []).includes(a.name)) c.removeAttribute(a.name);
    }
  };
  walk(root);
  root.querySelectorAll('p, li, h2, h3, h4, h5, h6, figure').forEach(e => { if (!e.textContent.trim() && !e.querySelector('img, iframe, video')) e.remove(); });
  const html = root.innerHTML.replace(/\\n\\s*\\n+/g, '\\n').replace(/>\\s+</g, '>\\n<').trim();
  const leftovers = (html.match(/\\[[a-z_-]+[^\\]]*\\]|wp-content\\/plugins|elementor/gi) || []).slice(0, 10);
  const h1 = document.querySelector('h1');
  return { html, images, notes, leftovers, h1: h1 ? h1.textContent.trim() : '', live: document.documentElement.outerHTML, text: root.textContent.replace(/\\s+/g, ' ').trim() };
})()`;

const report = { origin, at: new Date().toISOString(), types: wanted, count: 0, failed: [], unfaithful: [], skippedTypes, missingAlt: 0 };
const assets = new Map(fs.existsSync(path.join('migration', 'raw', 'assets.json')) ? JSON.parse(fs.readFileSync(path.join('migration', 'raw', 'assets.json'), 'utf8')).map((a) => [a.url, a]) : []);
const fileFor = (url) => 'media/' + decodeURIComponent(new URL(url).pathname.split('/').pop()).toLowerCase().replace(/-\d+x\d+(?=\.\w+$)/, '').replace(/[^\w.-]+/g, '-');

const browser = await launch();
try {
  const page = await browser.newPage();
  await page.viewport(1440);
  for (const row of queue) {
    const u = new URL(row.old_url);
    const key = u.pathname + u.search;
    const meta = seo[key] ?? {};
    const lang = row.lang || (meta.lang ?? '').split('-')[0] || defaultLang;
    const parts = u.pathname.split('/').filter(Boolean);
    if (langCodes.includes(parts[0])) parts.shift();
    const slug = parts.pop() ?? 'home';
    const defaultUrl = meta.alternates?.[defaultLang] ?? Object.entries(meta.alternates ?? {}).find(([l]) => l.split('-')[0] === defaultLang)?.[1];
    const translationKey = defaultUrl ? new URL(defaultUrl).pathname : u.pathname;
    try {
      await page.goto(row.old_url, 1000);
      const r = await page.evaluate(CLEAN);
      fs.writeFileSync(path.join('migration', 'raw', 'live', `${row.type}--${lang}--${slug}.html`), r.live);
      const wpFile = path.join('migration', 'raw', 'wp', lang, `${slug}.json`);
      const wp = fs.existsSync(wpFile) ? JSON.parse(fs.readFileSync(wpFile, 'utf8')) : {};
      const fields = Object.fromEntries(Object.entries(wp.meta ?? {}).map(([k, v]) => [k.replace(/^_/, '').replace(/_meta_key$/, ''), v]));
      for (const [k, target] of Object.entries(REFERENCES)) if (fields[k] && typeof fields[k] !== 'object') fields[k] = { ref: target, slug: String(fields[k]) };
      if (HIERARCHICAL.includes(row.type) && parts.length > prefixLength(row.type)) fields.parent = { ref: COLLECTION_OF[row.type] ?? row.type, slug: parts.at(-1) };
      for (const img of r.images) {
        if (new URL(img.src).origin !== origin) continue;
        if (!assets.has(img.src)) assets.set(img.src, { url: img.src, file: fileFor(img.src), alt: img.alt });
        if (!img.alt) report.missingAlt++;
      }
      const og = meta.og?.image && new URL(meta.og.image).origin === origin ? meta.og.image : null;
      if (og && !assets.has(og)) assets.set(og, { url: og, file: fileFor(og), alt: '' });
      const payload = {
        collection: COLLECTION_OF[row.type] ?? row.type,
        slug,
        lang,
        translationKey,
        status: 'published',
        publishedAt: meta.published ?? wp.date ?? null,
        data: { title: wp.title ?? r.h1 ?? meta.h1 ?? '', content: r.html, excerpt: wp.excerpt ?? '', ...fields },
        terms: wp.terms ?? {},
        featuredImage: og ? assets.get(og).file : null,
        seo: { title: meta.title ?? row.title, description: meta.description ?? row.meta_description ?? '', canonical: meta.canonical && meta.canonical !== row.old_url ? meta.canonical : null, noindex: /noindex/i.test(meta.robots ?? row.robots ?? ''), ogImage: og ? assets.get(og).file : null },
        oldUrl: row.old_url,
        words: r.text.split(' ').length,
      };
      fs.mkdirSync(path.join('migration', 'out', payload.collection, lang), { recursive: true });
      fs.writeFileSync(path.join('migration', 'out', payload.collection, lang, `${slug}.json`), JSON.stringify(payload, null, 2) + '\n');
      report.count++;
      if (r.notes.length || r.leftovers.length) report.unfaithful.push({ url: row.old_url, notes: [...new Set(r.notes)], leftovers: r.leftovers });
      process.stderr.write(`${payload.collection}/${lang}/${slug}\n`);
    } catch (e) {
      report.failed.push({ url: row.old_url, error: e.message });
    }
    await new Promise((r) => setTimeout(r, delay));
  }
} finally {
  await browser.close();
}

fs.writeFileSync(path.join('migration', 'raw', 'assets.json'), JSON.stringify([...assets.values()], null, 2) + '\n');
fs.writeFileSync(path.join('migration', 'extract-report.json'), JSON.stringify(report, null, 2) + '\n');
process.stdout.write(JSON.stringify({ count: report.count, failed: report.failed.length, unfaithful: report.unfaithful.length, missingAlt: report.missingAlt, assets: assets.size, skippedTypes }, null, 2) + '\n');
process.exit(report.failed.length ? 1 : 0);
