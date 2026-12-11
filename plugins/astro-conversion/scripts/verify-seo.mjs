#!/usr/bin/env node
// verify:seo (runbook §10.7): fetches every kept page from a running site and compares its head with
// the live values saved in docs/seo-metadata.json — title, description, canonical path, robots noindex,
// og:title/description/type, article times, JSON-LD types, page language and direction, and the
// hreflang alternates (as paths, so staging hosts compare equal). A difference passes only when a rule in
// docs/seo-explained.json explains it: [{ "field": "robots", "path": "^/thank-you/", "reason": "…" }].
//   node verify-seo.mjs --base https://staging.hotel.example [--staging] [--delay 200]
// --staging expects noindex on every page (EmDash staging mode) instead of the live robots value.
// Writes docs/verify-seo.json. Exit 1 when any difference is unexplained.

import fs from 'node:fs';
import path from 'node:path';
import { get } from './lib/http.mjs';
import { parse } from './lib/csv.mjs';
import { seo } from './lib/html.mjs';

const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]?.startsWith('--') ? true : all[i + 1] ?? true]] : acc), []));
if (!flags.base || flags.base === true) {
  process.stderr.write('Usage: node verify-seo.mjs --base https://staging.hotel.example [--staging]\n');
  process.exit(1);
}
const base = flags.base.replace(/\/$/, '');
const opts = { delayMs: Number(flags.delay ?? 200) };
const live = JSON.parse(fs.readFileSync(path.join('docs', 'seo-metadata.json'), 'utf8'));
const rulesFile = path.join('docs', 'seo-explained.json');
const rules = fs.existsSync(rulesFile) ? JSON.parse(fs.readFileSync(rulesFile, 'utf8')) : [];
const inventory = parse(fs.readFileSync(path.join('docs', 'url-inventory.csv'), 'utf8')).filter((r) => r.action === 'keep');

const pathOf = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u ?? ''; } };
const noindex = (r) => /noindex/i.test(r ?? '');
// Languages the owner dropped in scope (scope.languages[code] === false) are not expected among the alternates.
const stateFile = path.join('.astro-conversion', 'state.json');
const dropped = new Set(Object.entries(fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')).scope?.languages ?? {} : {}).filter(([, keep]) => !keep).map(([l]) => l));
const alts = (a) => Object.entries(a ?? {}).filter(([l]) => !dropped.has(l.split('-')[0])).map(([l, u]) => `${l}=${pathOf(u)}`).sort().join(' ');
const norm = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const explained = new Map();
const unexplained = [];
let checked = 0;

for (const row of inventory) {
  const key = pathOf(row.old_url);
  const was = live[key];
  if (!was) continue;
  const p = row.new_url || key;
  const res = await get(base + p, opts);
  if (res.status !== 200) { unexplained.push({ path: p, field: 'status', live: 200, now: res.status }); continue; }
  const now = seo(res.text, base + p);
  checked++;
  const pairs = {
    title: [norm(was.title), norm(now.title)],
    description: [norm(was.description), norm(now.description)],
    canonical: [pathOf(was.canonical), pathOf(now.canonical)],
    robots: [flags.staging ? true : noindex(was.robots), noindex(now.robots)],
    ogTitle: [norm(was.og?.title), norm(now.og?.title)],
    ogDescription: [norm(was.og?.description), norm(now.og?.description)],
    ogType: [was.og?.type ?? '', now.og?.type ?? ''],
    published: [was.published ?? '', now.published ?? ''],
    modified: [was.modified ?? '', now.modified ?? ''],
    jsonLd: [[...(was.jsonLdTypes ?? [])].sort().join(','), [...(now.jsonLdTypes ?? [])].sort().join(',')],
    lang: [(was.lang ?? '').split('-')[0], (now.lang ?? '').split('-')[0]],
    dir: [was.dir || 'ltr', now.dir || 'ltr'],
    hreflang: [alts(was.alternates), alts(now.alternates)],
  };
  for (const [field, [a, b]] of Object.entries(pairs)) {
    if (a === b) continue;
    const rule = rules.find((r) => r.field === field && new RegExp(r.path ?? '.*').test(p));
    if (rule) explained.set(rule.reason, (explained.get(rule.reason) ?? 0) + 1);
    else unexplained.push({ path: p, field, live: a, now: b });
  }
}

const report = { base, at: new Date().toISOString(), staging: !!flags.staging, pages: checked, explained: Object.fromEntries(explained), unexplained: unexplained.length, examples: unexplained.slice(0, 25) };
fs.writeFileSync(path.join('docs', 'verify-seo.json'), JSON.stringify(report, null, 2) + '\n');
process.stdout.write(JSON.stringify(report, null, 2) + '\n');
process.exit(unexplained.length ? 1 : 0);
