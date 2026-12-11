#!/usr/bin/env node
// Downloads the owner's media listed in migration/raw/assets.json (runbook §7.4), one at a time,
// skipping files already present, and writes docs/image-map.csv (old_url,new_asset,alt,status).
//   node migrate-media.mjs [--delay 300]
// Writes migration/media/<file>. Media already broken on the live site is listed, not fatal.

import fs from 'node:fs';
import path from 'node:path';
import { stringify } from './lib/csv.mjs';

const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const delay = Number(flags.delay ?? 300);
const assets = JSON.parse(fs.readFileSync(path.join('migration', 'raw', 'assets.json'), 'utf8'));
fs.mkdirSync(path.join('migration', 'media'), { recursive: true });

const rows = [];
let bytes = 0;
for (const a of assets) {
  const target = path.join('migration', a.file);
  let status = 'ok';
  if (!fs.existsSync(target)) {
    try {
      const res = await fetch(a.url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; site-migration)' } });
      if (!res.ok) status = `broken ${res.status}`;
      else fs.writeFileSync(target, Buffer.from(await res.arrayBuffer()));
    } catch (e) {
      status = `broken ${e.cause?.code ?? e.message}`;
    }
    await new Promise((r) => setTimeout(r, delay));
  }
  if (fs.existsSync(target)) bytes += fs.statSync(target).size;
  rows.push({ old_url: a.url, new_asset: status === 'ok' ? a.file : '', alt: a.alt, status });
}
fs.writeFileSync(path.join('docs', 'image-map.csv'), stringify(rows, ['old_url', 'new_asset', 'alt', 'status']));
const broken = rows.filter((r) => r.status !== 'ok');
process.stdout.write(JSON.stringify({ files: rows.length - broken.length, megabytes: +(bytes / 1048576).toFixed(1), broken: broken.map((r) => `${r.old_url} (${r.status})`), missingAlt: rows.filter((r) => !r.alt && r.status === 'ok').length }, null, 2) + '\n');
