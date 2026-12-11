#!/usr/bin/env node
// verify:urls (runbook §10.8) against a running site (staging before launch, production after):
//   every keep URL answers 200; every redirect answers exactly one 301/308 to its target, which answers 200;
//   every old media URL answers 200; every sitemap URL answers 200; no redirect starts at a kept page.
//   node verify-urls.mjs --base https://staging.hotel.example [--delay 200] [--skip-media] [--max N]
// --max N checks at most N items per group (a quick smoke test; never for the launch gate).
// Reads docs/url-inventory.csv, docs/redirects.csv, docs/image-map.csv. Writes docs/verify-urls.json.
// Exit 1 on any failure.

import fs from 'node:fs';
import path from 'node:path';
import { get } from './lib/http.mjs';
import { parse } from './lib/csv.mjs';
import { readSitemaps } from './lib/sitemaps.mjs';

const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] ?? true]] : acc), []));
if (!flags.base) {
  process.stderr.write('Usage: node verify-urls.mjs --base https://staging.hotel.example\n');
  process.exit(1);
}
const base = flags.base.replace(/\/$/, '');
const opts = { delayMs: Number(flags.delay ?? 200), body: false };
const cap = (list) => list.slice(0, flags.max ? Number(flags.max) : Infinity);
const read = (f) => (fs.existsSync(f) ? parse(fs.readFileSync(f, 'utf8')) : []);
const inventory = read(path.join('docs', 'url-inventory.csv'));
const redirects = read(path.join('docs', 'redirects.csv'));
const media = flags['skip-media'] ? [] : read(path.join('docs', 'image-map.csv')).filter((r) => r.status === 'ok');

const groups = {};
const record = (group, ok, detail) => {
  groups[group] ??= { checked: 0, failures: [] };
  groups[group].checked++;
  if (!ok) groups[group].failures.push(detail);
};
const local = (u) => { const x = new URL(u, base); return x.pathname + x.search; };

// 1. Kept pages
const kept = new Set();
for (const r of cap(inventory.filter((r) => r.action === 'keep'))) {
  const p = r.new_url || local(r.old_url);
  kept.add(p);
  const res = await get(base + p, opts);
  record('keep', res.status === 200, `${p} → ${res.status}${res.location ? ' ' + local(res.location) : ''}`);
}

// 2. Redirects: one hop, to a 200
for (const r of cap(redirects.filter((r) => /^30[1278]$/.test(r.status)))) {
  const res = await get(base + r.source, opts);
  if (!/^30[178]$/.test(String(res.status)) || !res.location) { record('redirects', false, `${r.source} → ${res.status} (expected ${r.status})`); continue; }
  const to = local(res.location);
  if (to !== r.target) { record('redirects', false, `${r.source} → ${to} (expected ${r.target})`); continue; }
  const end = await get(base + to, opts);
  record('redirects', end.status === 200, `${r.source} → ${to} → ${end.status}${end.status >= 300 && end.status < 400 ? ' (chain)' : ''}`);
}
for (const r of redirects.filter((r) => kept.has(r.source))) record('shadowing', false, `redirect source ${r.source} is a kept page`);
groups.shadowing ??= { checked: redirects.length, failures: [] };

// 3. Old media URLs
for (const r of cap(media)) {
  const p = local(r.old_url);
  const res = await get(base + p, { ...opts, method: 'HEAD' });
  record('media', res.status === 200, `${p} → ${res.status}`);
}

// 4. The new sitemap
const { pages } = await readSitemaps(base, { delayMs: opts.delayMs });
for (const u of cap([...pages.keys()])) {
  const p = local(u);
  const res = await get(base + p, opts);
  record('sitemap', res.status === 200, `${p} → ${res.status}`);
}

const report = { base, at: new Date().toISOString(), groups: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, { checked: v.checked, failures: v.failures.length, examples: v.failures.slice(0, 15) }])) };
report.failures = Object.values(report.groups).reduce((n, g) => n + g.failures, 0);
fs.writeFileSync(path.join('docs', 'verify-urls.json'), JSON.stringify(report, null, 2) + '\n');
process.stdout.write(JSON.stringify(report, null, 2) + '\n');
process.exit(report.failures ? 1 : 0);
