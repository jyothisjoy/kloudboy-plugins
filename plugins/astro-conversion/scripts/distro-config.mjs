#!/usr/bin/env node
// Writes metahotels.config.json (distro contract §2) from the state file's scope and the URL inventory.
//   node distro-config.mjs [--name "Hotel Example"] [--timezone Asia/Dubai] [--blog-prefix blog]
// Languages come from scope (lang:<code>=yes|no|default); the site locale is the default language.
// Run in the project root after the distro is installed. Prints the file. Exit 1 when scope is incomplete.

import fs from 'node:fs';
import path from 'node:path';
import { FEATURES } from './lib/steps.mjs';
import { parse } from './lib/csv.mjs';

const TYPES = ['hotel', 'hotel_room', 'offer', 'facility', 'hotel_surrounding', 'destination', 'restaurant', 'meeting', 'career'];
const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const state = JSON.parse(fs.readFileSync(path.join('.astro-conversion', 'state.json'), 'utf8'));

const missing = [...FEATURES.filter((f) => typeof state.scope[f] !== 'boolean'), ...TYPES.filter((t) => typeof state.scope.contentTypes?.[t] !== 'boolean').map((t) => `type:${t}`), ...(state.scope.defaultLanguage ? [] : ['languages (lang:<code>=default)'])];
if (missing.length) {
  process.stderr.write(`Scope not decided for: ${missing.join(', ')}. Run /astro-conversion:scope again.\n`);
  process.exit(1);
}

const RTL = ['ar', 'he', 'fa', 'ur'];
const def = state.scope.defaultLanguage;
const codes = [def, ...Object.keys(state.scope.languages ?? {}).filter((l) => l !== def && state.scope.languages[l]).sort()];

// URL pattern per enabled type: the most common "/<prefix>/{slug}" among its kept inventory rows,
// without the language prefix ("/ar/room/x/" counts as "/room/{slug}").
const rows = fs.existsSync(path.join('docs', 'url-inventory.csv')) ? parse(fs.readFileSync(path.join('docs', 'url-inventory.csv'), 'utf8')) : [];
const kept = rows.filter((r) => r.action === 'keep');
const prefixDefault = kept.some((r) => r.lang === def && new URL(r.old_url).pathname.startsWith(`/${def}/`));
const urlPatterns = {};
for (const t of TYPES.filter((t) => state.scope.contentTypes[t])) {
  const counts = new Map();
  for (const r of kept.filter((r) => r.type === t)) {
    const parts = new URL(r.old_url).pathname.split('/').filter(Boolean);
    if (codes.includes(parts[0]) && (parts[0] !== def || prefixDefault)) parts.shift();
    const pattern = '/' + [...parts.slice(0, -1), '{slug}'].join('/');
    counts.set(pattern, (counts.get(pattern) ?? 0) + 1);
  }
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (best) urlPatterns[t] = best[0];
}

const config = {
  site: { origin: state.site.origin, name: flags.name ?? '', locale: def, timezone: flags.timezone ?? '' },
  languages: { default: def, prefixDefault, list: codes.map((code) => ({ code, dir: RTL.includes(code) ? 'rtl' : 'ltr' })) },
  contentTypes: Object.fromEntries(TYPES.map((t) => [t, state.scope.contentTypes[t]])),
  features: Object.fromEntries(FEATURES.map((f) => [f, state.scope[f]])),
  blogPrefix: flags['blog-prefix'] ?? '',
  urlPatterns,
};
fs.writeFileSync('metahotels.config.json', JSON.stringify(config, null, 2) + '\n');
process.stdout.write(JSON.stringify(config, null, 2) + '\n');
