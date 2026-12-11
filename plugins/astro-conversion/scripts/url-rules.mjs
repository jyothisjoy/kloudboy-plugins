#!/usr/bin/env node
// Applies the URL rules the owner approves (gate G1, runbook §4.5) to every inventory row and every
// extra WordPress redirect, then checks the result: every row has an action, every 301 ends at a URL
// that will answer 200 on the new site, no chains, no loops.
//
//   node url-rules.mjs            apply docs/url-rules.json, write the decisions, check
//   node url-rules.mjs --check    check only (no writes)
//
// docs/url-rules.json:
// {
//   "rules": [
//     { "name": "Content kept at the same URL", "match": { "status": "200", "type": ["page", "post", "room"] }, "action": "keep" },
//     { "name": "Pagination to its first page", "match": { "path": "^(.*/)page/\\d+/$" }, "action": "301", "target": "$1" },
//     { "name": "Live redirects, mirrored",     "match": { "status": "^30" }, "action": "mirror" },
//     { "name": "WordPress variants, mirrored", "match": { "group": ".*" }, "action": "mirror" }
//   ],
//   "newUrls": ["/rss.xml", "/sitemap-index.xml"]
// }
// match: type (list), group (regex, extra redirects only), status (regex on the live status), path (regex on
// path+query). First matching rule wins. action: keep | 301 (target, may use $1…) | mirror (where live ends) | 410.
// newUrls: paths the new site adds, which are valid 301 targets.
//
// Writes: new_url/action in docs/url-inventory.csv, new_path in docs/extra-redirects.csv,
// docs/redirects.csv (source,target,status,group,notes,origin) and docs/inventory/url-rules-report.json.

import fs from 'node:fs';
import path from 'node:path';
import { parse, stringify } from './lib/csv.mjs';
import { INVENTORY_COLUMNS } from './lib/columns.mjs';

const checkOnly = process.argv.includes('--check');
const file = (...p) => path.join('docs', ...p);
const inventory = parse(fs.readFileSync(file('url-inventory.csv'), 'utf8'));
const extra = fs.existsSync(file('extra-redirects.csv')) ? parse(fs.readFileSync(file('extra-redirects.csv'), 'utf8')) : [];
const config = JSON.parse(fs.readFileSync(file('url-rules.json'), 'utf8'));
const pathOf = (u) => { const x = new URL(u, 'http://x'); return x.pathname + x.search; };

// Every source path with what the live site did.
const items = [
  ...inventory.map((r) => ({ kind: 'inventory', row: r, path: pathOf(r.old_url), type: r.type, group: '', status: r.http_status, live: r.redirect_target ? pathOf(r.redirect_target) : '' })),
  ...extra.map((r) => ({ kind: 'extra', row: r, path: r.old_path, type: '', group: r.group, status: r.live_chain.split(' > ')[0], live: r.live_url ? pathOf(r.live_url) : '' })),
];

const perRule = config.rules.map((r) => ({ name: r.name, action: r.action, count: 0 }));
if (!checkOnly) {
  for (const it of items) {
    const i = config.rules.findIndex(({ match: m = {} }) =>
      (!m.type || [].concat(m.type).includes(it.type)) &&
      (!m.group || (it.kind === 'extra' && new RegExp(m.group).test(it.group))) &&
      (!m.status || new RegExp(m.status).test(it.status)) &&
      (!m.path || new RegExp(m.path).test(it.path)));
    const rule = config.rules[i];
    it.rule = rule?.name ?? '';
    if (!rule) { it.action = ''; it.target = ''; continue; }
    perRule[i].count++;
    it.action = rule.action === 'mirror' ? '301' : rule.action;
    it.target = rule.action === 'keep' ? it.path
      : rule.action === '301' ? rule.target.replace(/\$(\d)/g, (_, n) => it.path.match(new RegExp(rule.match?.path ?? '$^'))?.[n] ?? '')
      : rule.action === 'mirror' ? (it.live && it.live !== it.path ? it.live : '') // live answered 200 itself: nothing to mirror
      : '';
  }
} else {
  for (const it of items) {
    it.action = it.kind === 'inventory' ? it.row.action : it.row.new_path ? '301' : '';
    it.target = it.kind === 'inventory' ? it.row.new_url : it.row.new_path;
  }
}

// Flatten: a 301 to a path that itself redirects goes straight to the end of the chain.
const redirectOf = new Map(items.filter((i) => i.action === '301').map((i) => [i.path, i]));
const kept = new Set([...items.filter((i) => i.action === 'keep').map((i) => i.path), ...(config.newUrls ?? [])]);
const problems = { noAction: [], noTarget: [], targetNot200: [], loops: [], chainsFlattened: 0 };
for (const it of items.filter((i) => i.action === '301')) {
  if (!it.target) { problems.noTarget.push(it.path); continue; }
  const seen = new Set([it.path]);
  let target = it.target;
  while (redirectOf.has(target) && !kept.has(target)) {
    if (seen.has(target)) { problems.loops.push(it.path); break; }
    seen.add(target);
    target = redirectOf.get(target).target;
  }
  if (target !== it.target) { if (checkOnly) problems.loops.push(`${it.path} (chain)`); else { problems.chainsFlattened++; it.target = target; } }
  if (target === it.path) problems.loops.push(it.path);
  else if (!kept.has(target)) problems.targetNot200.push(`${it.path} -> ${target}`);
}
for (const it of items) if (!['keep', '301', '410'].includes(it.action)) problems.noAction.push(it.path);

const gone = items.filter((i) => i.action === '410').map((i) => i.path);
const pass = !problems.noAction.length && !problems.noTarget.length && !problems.targetNot200.length && !problems.loops.length;

if (!checkOnly) {
  for (const it of items) {
    if (it.kind === 'inventory') Object.assign(it.row, { action: it.action, new_url: it.target });
    else it.row.new_path = it.action === '301' ? it.target : it.action === 'keep' ? it.path : '';
  }
  fs.writeFileSync(file('url-inventory.csv'), stringify(inventory, INVENTORY_COLUMNS));
  if (extra.length) fs.writeFileSync(file('extra-redirects.csv'), stringify(extra, ['old_path', 'new_path', 'group', 'live_chain', 'live_url']));
  const redirects = items.filter((i) => i.action === '301' || i.action === '410').map((i) => ({
    source: i.path, target: i.action === '410' ? '' : i.target, status: i.action, group: i.kind === 'extra' ? i.group : i.type, notes: i.rule, origin: i.kind,
  }));
  fs.writeFileSync(file('redirects.csv'), stringify(redirects, ['source', 'target', 'status', 'group', 'notes', 'origin']));
}

const report = {
  pass,
  rows: items.length,
  rules: checkOnly ? undefined : perRule,
  keep: items.filter((i) => i.action === 'keep').length,
  redirects: items.filter((i) => i.action === '301').length,
  gone: gone.length,
  chainsFlattened: problems.chainsFlattened,
  problems: Object.fromEntries(Object.entries(problems).filter(([k]) => k !== 'chainsFlattened').map(([k, v]) => [k, { count: v.length, examples: v.slice(0, 15) }])),
};
fs.mkdirSync(file('inventory'), { recursive: true });
if (!checkOnly) fs.writeFileSync(file('inventory', 'url-rules-report.json'), JSON.stringify(report, null, 2) + '\n');
process.stdout.write(JSON.stringify(report, null, 2) + '\n');
process.exit(pass ? 0 : 1);
