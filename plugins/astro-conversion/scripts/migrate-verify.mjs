#!/usr/bin/env node
// Migration gates (runbook §7.8) against the rendered new site: every extracted payload must answer 200
// at its old path with the exact old title and description and its language in <html lang>, keep at
// least 98 % of the live page's words,
// have no image without alt, no builder/shortcode leftovers, no broken internal links or media, and
// expose no email addresses.
//   node migrate-verify.mjs --base http://localhost:4321 [--delay 200]
// Reads migration/out/<collection>/<lang>/<slug>.json. Writes docs/migration-report.json. Exit 1 when any gate fails.

import fs from 'node:fs';
import path from 'node:path';
import { decode, seo, links, images } from './lib/html.mjs';

const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
if (!flags.base) {
  process.stderr.write('Usage: node migrate-verify.mjs --base http://localhost:4321\n');
  process.exit(1);
}
const base = flags.base.replace(/\/$/, '');
const delay = Number(flags.delay ?? 200);
const out = path.join('migration', 'out');
const payloads = fs.readdirSync(out).flatMap((c) => fs.readdirSync(path.join(out, c)).flatMap((l) => fs.readdirSync(path.join(out, c, l)).map((f) => JSON.parse(fs.readFileSync(path.join(out, c, l, f), 'utf8')))));

const words = (html) => decode(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).toLowerCase().match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}’'-]+/gu) ?? []; // CJK: one character = one word
const gates = { exists: [], title: [], description: [], lang: [], words: [], alt: [], leftovers: [], emails: [] };
const linkTargets = new Set();
let liveWords = 0, foundWords = 0;

for (const p of payloads) {
  const pathname = new URL(p.oldUrl).pathname;
  const res = await fetch(base + pathname, { redirect: 'manual' }).catch((e) => ({ status: e.message }));
  if (res.status !== 200) { gates.exists.push(`${pathname} → ${res.status}`); continue; }
  const html = await res.text();
  const head = seo(html, base + pathname);
  if (head.title !== p.seo.title) gates.title.push(`${pathname}: "${head.title}" ≠ "${p.seo.title}"`);
  if ((head.description ?? '') !== (p.seo.description ?? '')) gates.description.push(pathname);
  if (head.lang.split('-')[0] !== p.lang) gates.lang.push(`${pathname}: "${head.lang}" ≠ "${p.lang}"`);
  const built = new Set(words(html));
  const live = words(p.data.content);
  const hits = live.filter((w) => built.has(w)).length;
  liveWords += live.length; foundWords += hits;
  if (live.length && hits / live.length < 0.98) gates.words.push(`${pathname}: ${hits}/${live.length}`);
  const noAlt = (html.match(/<img\b(?![^>]*\balt=)[^>]*>/gi) ?? []).length;
  if (noAlt) gates.alt.push(`${pathname}: ${noAlt}`);
  const left = html.match(/wp-content|elementor|\[[a-z_]+(?:\s[^\]]*)?\]/gi);
  if (left) gates.leftovers.push(`${pathname}: ${[...new Set(left)].slice(0, 3).join(', ')}`);
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(html.replace(/mailto:[^"']+/g, ''))) gates.emails.push(pathname);
  for (const l of [...links(html, base + pathname), ...images(html, base + pathname)]) if (l.startsWith(base)) linkTargets.add(l.split('#')[0]);
  await new Promise((r) => setTimeout(r, delay));
}

const broken = [];
for (const url of linkTargets) {
  const res = await fetch(url, { method: 'HEAD', redirect: 'manual' }).catch(() => ({ status: 0 }));
  if (res.status !== 200 && !(res.status === 301 || res.status === 308)) broken.push(`${url.slice(base.length)} → ${res.status}`);
  await new Promise((r) => setTimeout(r, delay));
}

const report = {
  base, at: new Date().toISOString(), pages: payloads.length,
  wordsFound: `${foundWords} of ${liveWords}`,
  linksChecked: linkTargets.size,
  gates: { ...Object.fromEntries(Object.entries(gates).map(([k, v]) => [k, { failures: v.length, examples: v.slice(0, 10) }])), brokenLinks: { failures: broken.length, examples: broken.slice(0, 10) } },
};
fs.writeFileSync(path.join('docs', 'migration-report.json'), JSON.stringify(report, null, 2) + '\n');
process.stdout.write(JSON.stringify(report, null, 2) + '\n');
process.exit(Object.values(report.gates).some((g) => g.failures) ? 1 : 0);
