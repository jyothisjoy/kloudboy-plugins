#!/usr/bin/env node
// Builds the URL inventory and SEO baseline of a live WordPress site (runbook §4.2–4.3).
//
//   node inventory.mjs --origin https://hotel.example [--wp docs/inventory/wp-urls.csv]
//                      [--gsc docs/inventory/gsc-pages.csv] [--max 3000] [--delay 500]
//
// Sources: sitemaps, a crawl of internal links, the WordPress MCP list (--wp: url,type,comment_count),
// Search Console pages (--gsc) and probes of standard WordPress addresses.
// Writes, in the current directory: docs/url-inventory.csv, docs/url-inventory-images.csv,
// docs/seo-metadata.json, docs/inventory/summary.json. Read-only: GET requests only, sequential.

import fs from 'node:fs';
import path from 'node:path';
import { get } from './lib/http.mjs';
import { parse, stringify } from './lib/csv.mjs';
import { seo, links, images } from './lib/html.mjs';
import { readSitemaps } from './lib/sitemaps.mjs';
import { INVENTORY_COLUMNS } from './lib/columns.mjs';


const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
if (!flags.origin || !/^https?:\/\/[^/]+$/.test(flags.origin.replace(/\/$/, ''))) {
  process.stderr.write('Usage: node inventory.mjs --origin https://hotel.example [--wp file] [--gsc file] [--max 3000] [--delay 500]\n');
  process.exit(1);
}
const origin = flags.origin.replace(/\/$/, '');
const host = new URL(origin).host;
const max = Number(flags.max ?? 3000);
const opts = { delayMs: Number(flags.delay ?? 500) };

const IMAGE = /\.(jpe?g|png|gif|webp|avif|svg|ico)$/i;
const SKIP = /\.(css|js|mjs|map|woff2?|ttf|eot|mp4|webm|mp3|zip)$/i;
const PRIVATE = /\/(wp-admin|wp-login\.php|wp-json|xmlrpc\.php|wp-cron\.php|wp-content\/plugins|wp-includes)(\/|$)|[?&](replytocom|preview|s|add-to-cart)=/i;
const PROBES = ['/', '/feed/', '/comments/feed/', '/wp-sitemap.xml', '/sitemap_index.xml', '/sitemap.xml'];

const rows = new Map(); // url -> row
const imageRows = new Map(); // url -> { image_url, source }
const sources = new Map(); // url -> Set
const queue = [];
const skipped = { offSite: 0, query: 0, private: 0, fakePagination: 0, overMax: 0 };

function normalise(u) {
  const url = new URL(u);
  url.hash = '';
  return url.href;
}

function enqueue(u, source) {
  let url;
  try { url = new URL(u); } catch { return; }
  if (url.host !== host) { skipped.offSite++; return; }
  const href = normalise(url.href);
  if (PRIVATE.test(url.pathname + url.search)) { skipped.private++; return; }
  if (SKIP.test(url.pathname)) return;
  if (IMAGE.test(url.pathname)) {
    if (!imageRows.has(href)) imageRows.set(href, { image_url: href, source });
    return;
  }
  if (url.search && source === 'crawl') { skipped.query++; return; }
  if (!sources.has(href)) {
    sources.set(href, new Set());
    queue.push(href);
  }
  sources.get(href).add(source);
}

function typeOf(url, sitemapName, wpType) {
  if (wpType) return wpType;
  const fromSitemap = sitemapName && !/^(image|video|news)-/.test(sitemapName) && sitemapName.replace(/^wp-sitemap-(posts|taxonomies|users)-/, '').replace(/-?sitemap(-?\d+)?\.xml$/, '').replace(/-\d+\.xml$/, '');
  if (fromSitemap) return fromSitemap;
  const p = new URL(url).pathname;
  if (new URL(url).search) return 'query';
  if (p === '/') return 'home';
  if (/\/feed\/?$/.test(p)) return 'feed';
  if (/\.xml$/.test(p)) return 'sitemap';
  if (/\/page\/\d+\/?$/.test(p)) return 'pagination';
  if (/^\/(category)\//.test(p)) return 'category';
  if (/^\/(tag)\//.test(p)) return 'tag';
  if (/^\/author\//.test(p)) return 'author';
  if (/^\/\d{4}\/(\d{2}\/)?(\d{2}\/)?$/.test(p)) return 'date';
  if (/\.(pdf|docx?|xlsx?|pptx?)$/i.test(p)) return 'file';
  return 'unknown';
}

// --- sources (probes first, so --max never cuts them) ---
for (const p of PROBES) enqueue(origin + p, 'probe');
const sm = await readSitemaps(origin, opts);
for (const url of sm.pages.keys()) enqueue(url, 'sitemap');
for (const [url, name] of sm.images) imageRows.set(url, { image_url: url, source: `sitemap:${name}` });
for (const s of sm.sitemaps) enqueue(s, 'probe');

const wp = new Map();
if (flags.wp) for (const r of parse(fs.readFileSync(flags.wp, 'utf8'))) {
  wp.set(normalise(r.url), r);
  enqueue(r.url, 'wordpress');
}
const gsc = new Map();
if (flags.gsc) for (const r of parse(fs.readFileSync(flags.gsc, 'utf8'))) {
  const keys = Object.keys(r);
  const urlKey = keys.find((k) => /page|url|address/i.test(k)) ?? keys[0];
  const url = r[urlKey];
  if (!/^https?:/.test(url)) continue;
  gsc.set(normalise(url), { clicks: r[keys.find((k) => /clicks/i.test(k))] ?? '', impressions: r[keys.find((k) => /impressions/i.test(k))] ?? '' });
  enqueue(url, 'gsc');
}

// --- crawl ---
const metadata = {};
const paginationPrints = new Map(); // base -> Set of link fingerprints
let fetched = 0;
while (queue.length) {
  const url = queue.shift();
  if (fetched >= max) { skipped.overMax += 1 + queue.length; break; }
  fetched++;
  const res = await get(url, opts);
  const row = {
    old_url: url,
    type: typeOf(url, sm.pages.get(url), wp.get(url)?.type),
    source: [...sources.get(url)].sort().join(';'),
    http_status: res.status || res.error,
    redirect_target: res.location,
    robots: res.robotsHeader,
    comment_count: wp.get(url)?.comment_count ?? '',
    gsc_clicks: gsc.get(url)?.clicks ?? '',
    gsc_impressions: gsc.get(url)?.impressions ?? '',
    new_url: '',
    action: '',
    lang: '',
  };
  if (res.location) enqueue(res.location, 'redirect');
  if (res.status === 200 && /html/.test(res.type)) {
    const found = links(res.text, url);
    const pg = new URL(url).pathname.match(/^(.*)\/page\/\d+\/?$/);
    if (pg) {
      const print = found.filter((l) => !/\/page\/\d+/.test(l)).sort().join('\n');
      const seen = paginationPrints.get(pg[1]) ?? new Set();
      paginationPrints.set(pg[1], seen);
      if (seen.has(print) && !sources.get(url).has('sitemap')) { skipped.fakePagination++; continue; }
      seen.add(print);
    }
    const s = seo(res.text, url);
    Object.assign(row, { title: s.title, meta_description: s.description, h1: s.h1, canonical: s.canonical, robots: [s.robots, res.robotsHeader].filter(Boolean).join('; '), lang: s.lang.split('-')[0] });
    metadata[new URL(url).pathname + new URL(url).search] = s;
    found.forEach((l) => enqueue(l, 'crawl'));
    images(res.text, url).forEach((i) => enqueue(i, 'crawl'));
  }
  rows.set(url, row);
  if (fetched % 50 === 0) process.stderr.write(`${fetched} fetched, ${queue.length} queued\n`);
}

// --- write ---
fs.mkdirSync(path.join('docs', 'inventory'), { recursive: true });
const sorted = [...rows.values()].sort((a, b) => a.old_url.localeCompare(b.old_url));
fs.writeFileSync(path.join('docs', 'url-inventory.csv'), stringify(sorted, INVENTORY_COLUMNS));
fs.writeFileSync(path.join('docs', 'url-inventory-images.csv'), stringify([...imageRows.values()].sort((a, b) => a.image_url.localeCompare(b.image_url)), ['image_url', 'source']));
fs.writeFileSync(path.join('docs', 'seo-metadata.json'), JSON.stringify(Object.fromEntries(Object.entries(metadata).sort()), null, 2) + '\n');
const byStatus = {};
const byType = {};
const byLang = {};
for (const r of sorted) {
  byStatus[r.http_status] = (byStatus[r.http_status] ?? 0) + 1;
  byType[r.type] = (byType[r.type] ?? 0) + 1;
  if (r.lang) byLang[r.lang] = (byLang[r.lang] ?? 0) + 1;
}
const summary = { origin, at: new Date().toISOString(), urls: sorted.length, images: imageRows.size, sitemaps: sm.sitemaps, sitemapPages: sm.pages.size, byStatus, byType, byLang, skipped };
fs.writeFileSync(path.join('docs', 'inventory', 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
