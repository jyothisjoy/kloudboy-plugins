#!/usr/bin/env node
// WordPress MCP check: after the crawl (and media.mjs), compare what the site's own MCP said
// (<capture>/wp-mcp/, from wp-mcp.mjs) with what the crawl saw, and write <capture>/wp-mcp/check.json.
// Reads files only; never contacts the site. Every finding is evidence for the plan and the
// README's Notes, never a reason to edit the capture.
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNodeVersion } from './lib/node-version.mjs';
import { exactSource, sitePath } from './wp-mcp.mjs';

const USAGE = `Usage: node wp-mcp-check.mjs --capture <dir>

Compare <dir>/wp-mcp/ (written by wp-mcp.mjs) with the capture, and write <dir>/wp-mcp/check.json:

  posts         every published post: captured (200), redirected (where to), another status,
                or never requested
  redirects     every enabled redirect rule with one exact source: matched in redirects.json,
                different (target or status), or not seen; rules that match more than one URL
                (regex, contains, starts or ends with) are listed under needsDecision, since
                no crawl can verify them and the host needs a rule for each
  seo           title, description, canonical and noindex from the SEO plugin against the
                captured head, where the plugin's value is literal text (no %variables%);
                no canonical is compared on a page live serves noindex
  translations  each Polylang translation set against the page's hreflang alternates
  customCode    Elementor Custom Code snippets that print only on some pages, with conditions
  media         library files the capture's media.json does not list (when media.mjs has run)

Reads files only. Run it after capture.mjs and media.mjs, before readme.mjs.
Exit codes: 0 done (whatever it finds), 2 usage error or a missing input.`;

const readJson = (dir, file) => {
  const path = join(dir, file);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
};

const decodePath = (p) => {
  try {
    return decodeURI(p);
  } catch {
    return p;
  }
};

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#039': "'", hellip: '…', ndash: '–', mdash: '—' };
export function normText(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9#]+);/gi, (m, e) => {
      if (/^#x/i.test(e)) return String.fromCodePoint(parseInt(e.slice(2), 16));
      if (/^#\d+$/.test(e) && e !== '#039') return String.fromCodePoint(Number(e.slice(1)));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

const normUrl = (u, origin) => {
  if (!u) return '';
  try {
    const url = new URL(u, origin);
    return `${url.host.toLowerCase().replace(/^www\./, '')}${decodePath(url.pathname)}${url.search}`;
  } catch {
    return String(u);
  }
};

const isLiteral = (s) => typeof s === 'string' && s.trim() !== '' && !s.includes('%');
const hasNoindex = (robots) => (Array.isArray(robots) ? robots.join(',') : String(robots ?? '')).toLowerCase().includes('noindex');

export function checkWpMcp(dir) {
  const meta = readJson(dir, 'meta.json') ?? {};
  const origin = meta.canonicalOrigin ?? meta.origin;
  const inventory = readJson(dir, 'inventory.json') ?? [];
  const captured = readJson(dir, 'redirects.json') ?? [];
  const posts = readJson(dir, 'wp-mcp/posts.json') ?? {};
  const seo = readJson(dir, 'wp-mcp/seo.json') ?? {};
  const rules = readJson(dir, 'wp-mcp/redirects.json') ?? [];
  const snippets = readJson(dir, 'wp-mcp/custom-code.json') ?? [];
  const library = readJson(dir, 'wp-mcp/media.json') ?? [];
  const capturedMedia = readJson(dir, 'media.json');

  const records = new Map(inventory.map((r) => [decodePath(r.path), r]));
  const redirectFrom = new Map(captured.map((r) => [decodePath(r.from), r]));
  const toPath = (to) => (to ? (sitePath(to, origin) ?? (to.startsWith('/') ? to : to)) : null);

  // Posts.
  const pathById = new Map();
  const postRows = [];
  for (const [type, list] of Object.entries(posts)) {
    for (const post of list) {
      const path = sitePath(post.link, origin);
      if (path) pathById.set(post.id, path);
      const key = path ? decodePath(path) : null;
      const record = key ? records.get(key) : null;
      const redirect = key ? redirectFrom.get(key) : null;
      let state;
      if (!path) state = { state: 'other-host', link: post.link };
      else if (record?.status === 200) state = { state: 'captured' };
      else if (redirect) state = { state: 'redirected', to: toPath(redirect.to), status: redirect.status };
      else if (record) state = { state: 'status', status: record.status };
      else state = { state: 'not-requested' };
      postRows.push({ type, id: post.id, path, language: post.language ?? null, ...state });
    }
  }
  const missing = postRows.filter((r) => r.state !== 'captured');

  // Redirect rules.
  const matched = [];
  const differs = [];
  const notSeen = [];
  const needsDecision = [];
  let disabled = 0;
  for (const rule of rules) {
    if (rule.enabled === false) {
      disabled += 1;
      continue;
    }
    const source = exactSource(rule);
    const ruleTo = toPath(rule.target);
    if (!source) {
      needsDecision.push({ id: rule.id, source: rule.source, match: rule.regex ? 'regex' : rule.sources?.[0]?.comparison ?? rule.match ?? null, target: ruleTo, code: rule.code });
      continue;
    }
    const seen = redirectFrom.get(decodePath(source));
    if (!seen) {
      const record = records.get(decodePath(source));
      notSeen.push({ id: rule.id, source, target: ruleTo, code: rule.code, captured: record ? record.status : 'not requested' });
      continue;
    }
    const seenTo = toPath(seen.to);
    const sameTarget = normUrl(seenTo, origin) === normUrl(ruleTo, origin);
    const sameCode = !rule.code || Number(seen.status) === Number(rule.code);
    (sameTarget && sameCode ? matched : differs).push({ id: rule.id, source, target: ruleTo, code: rule.code, capturedTo: seenTo, capturedStatus: seen.status });
  }

  // SEO fields.
  const seoRows = [];
  let compared = 0;
  for (const item of Object.values(seo)) {
    const path = sitePath(item.link, origin);
    const record = path ? records.get(decodePath(path)) : null;
    if (!record || record.status !== 200) continue;
    compared += 1;
    const eff = item.effective ?? {};
    const title = isLiteral(eff.title_template) ? eff.title_template : isLiteral(item.seo?.title) ? item.seo.title : null;
    const description = isLiteral(eff.description_template) ? eff.description_template : isLiteral(item.seo?.description) ? item.seo.description : null;
    const push = (field, wordpress, live) => seoRows.push({ path, field, wordpress, captured: live });
    if (title !== null && normText(title) !== normText(record.title)) push('title', title, record.title);
    if (description !== null && normText(description) !== normText(record.description)) push('description', description, record.description);
    // SEO plugins print no canonical on a noindex page (Rank Math, Yoast): nothing to compare there.
    const canonical = hasNoindex(record.robots) ? null : eff.canonical_url || item.seo?.canonical_url;
    if (canonical && normUrl(canonical, origin) !== normUrl(record.canonical, origin)) push('canonical', canonical, record.canonical);
    if (Array.isArray(eff.robots) && hasNoindex(eff.robots) !== hasNoindex(record.robots)) push('noindex', hasNoindex(eff.robots), hasNoindex(record.robots));
  }

  // Translation sets against hreflang alternates.
  const translationRows = [];
  let sets = 0;
  for (const list of Object.values(posts)) {
    for (const post of list) {
      const others = Object.entries(post.translations ?? {}).filter(([, id]) => id !== post.id);
      if (others.length === 0) continue;
      const path = pathById.get(post.id);
      const record = path ? records.get(decodePath(path)) : null;
      if (!record || record.status !== 200) continue;
      sets += 1;
      const alternates = new Set((record.alternates ?? []).filter((a) => a.hreflang).map((a) => normUrl(a.href, origin)));
      for (const [lang, id] of others) {
        const target = pathById.get(id);
        if (!target) continue; // a translation that is not published
        if (!alternates.has(normUrl(target, origin))) translationRows.push({ path, lang, expected: target });
      }
    }
  }

  // Custom code that prints only on some pages.
  const customCode = snippets
    .filter((s) => (s.status ?? 'publish') === 'publish')
    .map((s) => ({ id: s.id, title: s.title, location: s.location, conditions: s.conditions ?? [], everywhere: (s.conditions ?? []).length === 1 && s.conditions[0] === 'include/general' }));

  // Library files the capture does not list.
  let mediaRow = null;
  if (Array.isArray(capturedMedia)) {
    const listed = new Set(capturedMedia.map((m) => normUrl(m.url ?? m.path, origin)));
    const unlisted = library.filter((m) => m.url && !listed.has(normUrl(m.url, origin))).map((m) => sitePath(m.url, origin) ?? m.url);
    mediaRow = { library: library.length, unlisted: unlisted.length, files: unlisted.sort() };
  }

  return {
    checkedAt: new Date().toISOString(),
    posts: { published: postRows.length, captured: postRows.length - missing.length, missing },
    redirects: { rules: rules.length, disabled, matched: matched.length, differs, notSeen, needsDecision },
    seo: { compared, mismatches: seoRows },
    translations: { sets, missing: translationRows },
    customCode: { total: customCode.length, everywhere: customCode.filter((s) => s.everywhere).length, conditional: customCode.filter((s) => !s.everywhere) },
    media: mediaRow,
  };
}

function main() {
  assertNodeVersion();
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return;
  }
  const at = argv.indexOf('--capture');
  const capture = at === -1 ? null : argv[at + 1];
  if (!capture || capture.startsWith('--') || argv.length !== 2) {
    console.error(`--capture <dir> is required, and it is the only option\n\n${USAGE}`);
    process.exit(2);
  }
  const dir = resolve(capture);
  for (const file of ['inventory.json', 'wp-mcp/summary.json']) {
    if (!existsSync(join(dir, file))) {
      console.error(`No ${file} in ${dir}. Run ${file.startsWith('wp-mcp') ? 'wp-mcp.mjs' : 'capture.mjs'} first.`);
      process.exit(2);
    }
  }
  const check = checkWpMcp(dir);
  writeFileSync(join(dir, 'wp-mcp/check.json'), `${JSON.stringify(check, null, 2)}\n`);
  const r = check.redirects;
  console.log(`Posts: ${check.posts.captured} of ${check.posts.published} published captured; ${check.posts.missing.length} not (check.json posts.missing).`);
  console.log(`Redirect rules: ${r.matched} matched, ${r.differs.length} different, ${r.notSeen.length} not seen, ${r.needsDecision.length} need a decision (not an exact URL), ${r.disabled} disabled.`);
  console.log(`SEO: ${check.seo.mismatches.length} differences on ${check.seo.compared} captured pages.`);
  console.log(`Translations: ${check.translations.missing.length} hreflang links missing across ${check.translations.sets} translated pages.`);
  console.log(`Custom code: ${check.customCode.total} snippets, ${check.customCode.conditional.length} print only on some pages.`);
  if (check.media) console.log(`Media library: ${check.media.unlisted} of ${check.media.library} files not in the capture's media.json.`);
  else console.log('Media library: not compared (run media.mjs first).');
  console.log(`Wrote ${join(dir, 'wp-mcp/check.json')}.`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
