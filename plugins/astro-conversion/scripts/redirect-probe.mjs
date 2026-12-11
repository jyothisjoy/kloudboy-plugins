#!/usr/bin/env node
// Probes the addresses WordPress redirects on its own but no sitemap lists (runbook §4.4), and
// records what the live site does with each, so the new site can mirror it.
//
//   node redirect-probe.mjs [--origin https://hotel.example] [--blog-prefix blog]
//                           [--old-slugs docs/inventory/old-slugs.csv] [--delay 500]
//
// --old-slugs: a CSV with an `old_path` column (from the WordPress MCP, _wp_old_slug of published items).
// Reads docs/url-inventory.csv; writes docs/extra-redirects.csv
// (old_path,new_path,group,live_chain,live_url). Only variants the live site answers with a redirect
// or a 200 are kept; a 404 on live stays a 404 (nothing is invented).

import fs from 'node:fs';
import path from 'node:path';
import { parse, stringify } from './lib/csv.mjs';
import { chain } from './lib/http.mjs';

const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const origin = (flags.origin ?? JSON.parse(fs.readFileSync(path.join('.astro-conversion', 'state.json'), 'utf8')).site.origin).replace(/\/$/, '');
const opts = { delayMs: Number(flags.delay ?? 500) };
const rows = parse(fs.readFileSync(path.join('docs', 'url-inventory.csv'), 'utf8'));
const known = new Set(rows.map((r) => new URL(r.old_url).pathname + new URL(r.old_url).search));

const ARCHIVE = new Set(['feed', 'sitemap', 'file', 'pagination', 'date', 'author', 'home']);
const content = rows.filter((r) => /^(200|301|302|307|308)$/.test(r.http_status) && !ARCHIVE.has(r.type) && !new URL(r.old_url).search);
const kept = content.filter((r) => r.http_status === '200');

const variants = new Map(); // path -> group
const add = (p, group) => { if (!known.has(p) && !variants.has(p)) variants.set(p, group); };

for (const r of content) {
  const p = new URL(r.old_url).pathname;
  if (p !== '/' && p.endsWith('/')) add(p.slice(0, -1), r.http_status === '200' ? 'slashless-kept' : 'slashless-redirect');
}
for (const r of kept) {
  const p = new URL(r.old_url).pathname;
  if (p === '/' || !p.endsWith('/')) continue;
  add(`${p}comment-page-1/`, 'comment-page');
  add(`${p}2/`, 'page-number');
  const slug = p.split('/').filter(Boolean).pop();
  if (slug.includes('-')) add(`/${slug.split('-')[0]}/`, 'short-guess');
  if (flags['blog-prefix'] && p.startsWith(`/${flags['blog-prefix']}/`)) add(p.slice(flags['blog-prefix'].length + 1), 'unprefixed-post');
}
const upper = kept.find((r) => new URL(r.old_url).pathname.length > 1);
if (upper) add(new URL(upper.old_url).pathname.toUpperCase(), 'uppercase');
for (const p of ['/page/2/', '/wp-sitemap.xml', '/sitemap_index.xml', '/feed/']) add(p, 'fixed');
if (flags['old-slugs']) for (const r of parse(fs.readFileSync(flags['old-slugs'], 'utf8'))) if (r.old_path) add(r.old_path, 'old-slug');

const out = [];
let n = 0;
for (const [p, group] of variants) {
  const hops = await chain(origin + p, opts);
  const final = hops[hops.length - 1];
  if (++n % 50 === 0) process.stderr.write(`${n}/${variants.size} probed\n`);
  if (hops[0].status === 404 || hops[0].status === 0 || final.status === 404) continue;
  out.push({
    old_path: p,
    new_path: '',
    group,
    live_chain: hops.map((h) => h.status).join(' > '),
    live_url: final.url,
  });
}

fs.writeFileSync(path.join('docs', 'extra-redirects.csv'), stringify(out, ['old_path', 'new_path', 'group', 'live_chain', 'live_url']));
const byGroup = {};
out.forEach((r) => (byGroup[r.group] = (byGroup[r.group] ?? 0) + 1));
process.stdout.write(JSON.stringify({ probed: variants.size, kept: out.length, byGroup }, null, 2) + '\n');
