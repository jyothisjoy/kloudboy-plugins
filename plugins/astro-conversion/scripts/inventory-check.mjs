#!/usr/bin/env node
// Checks the inventory is complete and clean (runbook §4.2 and §4.3 Done-when):
// every sitemap page URL is in it, no duplicate rows, exact columns, no email or IPv4 addresses
// in the inventory files, every 200 HTML page has a title, and 5 random pages re-fetched still match.
//
//   node inventory-check.mjs [--origin https://hotel.example] [--sample 5] [--delay 500]
//
// Run in the project root. Prints a JSON report; exit 0 when every check passes, 1 otherwise.

import fs from 'node:fs';
import path from 'node:path';
import { parse } from './lib/csv.mjs';
import { get } from './lib/http.mjs';
import { seo } from './lib/html.mjs';
import { readSitemaps } from './lib/sitemaps.mjs';
import { INVENTORY_COLUMNS } from './lib/columns.mjs';

const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const read = (p) => fs.readFileSync(path.join(...p.split('/')), 'utf8');
const origin = (flags.origin ?? JSON.parse(read('.astro-conversion/state.json')).site.origin).replace(/\/$/, '');
const opts = { delayMs: Number(flags.delay ?? 500) };

const csv = read('docs/url-inventory.csv');
const rows = parse(csv);
const checks = {};

const header = csv.split(/\r?\n/, 1)[0];
checks.columns = { pass: header === INVENTORY_COLUMNS.join(','), detail: header };

const counts = new Map();
rows.forEach((r) => counts.set(r.old_url, (counts.get(r.old_url) ?? 0) + 1));
const dupes = [...counts].filter(([, n]) => n > 1).map(([u]) => u);
checks.noDuplicates = { pass: dupes.length === 0, detail: dupes.slice(0, 20) };

const sm = await readSitemaps(origin, opts);
const have = new Set(rows.map((r) => r.old_url));
const missing = [...sm.pages.keys()].filter((u) => !have.has(new URL(u).href));
checks.sitemapComplete = { pass: missing.length === 0, detail: { sitemapPages: sm.pages.size, missing: missing.length, examples: missing.slice(0, 20) } };

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const IPV4 = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
const pii = [];
for (const f of ['docs/url-inventory.csv', 'docs/url-inventory-images.csv', 'docs/seo-metadata.json', 'docs/extra-redirects.csv']) {
  if (!fs.existsSync(path.join(...f.split('/')))) continue;
  const text = read(f);
  const found = [...(text.match(EMAIL) ?? []), ...(text.match(IPV4) ?? [])].filter((m) => !/\.(png|jpe?g|webp|gif|svg)$/i.test(m));
  if (found.length) pii.push({ file: f, count: found.length });
}
checks.noPersonalData = { pass: pii.length === 0, detail: pii };

const NO_TITLE_OK = new Set(['feed', 'sitemap', 'file']);
const untitled = rows.filter((r) => r.http_status === '200' && !NO_TITLE_OK.has(r.type) && !r.title && r.h1 !== undefined && !/\.(xml|txt|pdf)$/i.test(r.old_url));
checks.titles = { pass: untitled.length === 0, detail: untitled.slice(0, 20).map((r) => r.old_url) };

const pages = rows.filter((r) => r.http_status === '200' && r.title);
const sample = [...pages].sort(() => Math.random() - 0.5).slice(0, Number(flags.sample ?? 5));
const drift = [];
for (const r of sample) {
  const res = await get(r.old_url, opts);
  const s = seo(res.text, r.old_url);
  if (s.title !== r.title || s.description !== r.meta_description) drift.push({ url: r.old_url, title: [r.title, s.title], description: [r.meta_description, s.description] });
}
checks.refetchMatches = { pass: drift.length === 0, detail: { sampled: sample.length, drift } };

const descriptionless = rows.filter((r) => r.http_status === '200' && r.title && !r.meta_description).length;
const titleCount = new Map();
pages.forEach((r) => titleCount.set(r.title, (titleCount.get(r.title) ?? 0) + 1));
const report = {
  origin,
  rows: rows.length,
  pass: Object.values(checks).every((c) => c.pass),
  checks,
  notes: {
    pagesWithoutDescription: descriptionless,
    duplicateTitles: [...titleCount].filter(([, n]) => n > 1).map(([t, n]) => ({ title: t, pages: n })).slice(0, 30),
  },
};
process.stdout.write(JSON.stringify(report, null, 2) + '\n');
process.exit(report.pass ? 0 : 1);
