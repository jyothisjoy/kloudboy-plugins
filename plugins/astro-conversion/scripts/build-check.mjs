#!/usr/bin/env node
// Checks a built template group in a real browser (runbook §8.4) and builds a compare page for gate G6.
//   node build-check.mjs --group home --base http://localhost:4321 --pages "home=/,about=/about/"
//                        [--widths 320,390,834,1440]
// Per page and width: full-page screenshot, horizontal overflow, console errors, CSP violations,
// images without alt, and (when the project has node_modules/axe-core) axe serious/critical issues.
// Writes docs/build/<group>/{<page>-<width>.webp,report.json,compare.html}. Page names should match
// those used by capture-reference so the compare page can show the saved reference beside the build.
// Exit 1 when any check fails.

import fs from 'node:fs';
import path from 'node:path';
import { launch } from './lib/browser.mjs';

const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
if (!flags.group || !flags.base || !flags.pages) {
  process.stderr.write('Usage: node build-check.mjs --group home --base http://localhost:4321 --pages "home=/,about=/about/"\n');
  process.exit(1);
}
const base = flags.base.replace(/\/$/, '');
const pages = flags.pages.split(',').map((p) => p.split(/=(.*)/s)).map(([name, u]) => ({ name: name.trim(), path: new URL(u.trim(), base + '/').pathname }));
const widths = (flags.widths ?? '320,390,834,1440').split(',').map(Number);
const DEVICE = { 1440: 'desktop', 834: 'tablet', 390: 'mobile' };
const out = path.join('docs', 'build', flags.group);
fs.mkdirSync(out, { recursive: true });
const axePath = path.join('node_modules', 'axe-core', 'axe.min.js');
const axe = fs.existsSync(axePath) ? fs.readFileSync(axePath, 'utf8') : null;

const PROBE = `(async () => {
  const step = Math.max(300, innerHeight * 0.7);
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) { scrollTo(0, y); await new Promise(r => setTimeout(r, 100)); }
  scrollTo(0, 0); await new Promise(r => setTimeout(r, 500));
  const wide = [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed').slice(0, 5).map(e => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/)[0] : ''));
  const result = {
    height: Math.min(document.documentElement.scrollHeight, 16000),
    overflow: document.documentElement.scrollWidth > innerWidth ? wide : [],
    noAlt: [...document.images].filter(i => !i.hasAttribute('alt')).length,
    title: document.title,
  };
  if (window.axe) {
    const r = await axe.run(document, { resultTypes: ['violations'] });
    result.axe = r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id + ' (' + v.nodes.length + ')');
  }
  return result;
})()`;

const report = { group: flags.group, base, at: new Date().toISOString(), axe: !!axe, pages: [] };
let failures = 0;
const browser = await launch();
try {
  const page = await browser.newPage();
  // Record script errors, console errors and CSP violations from the first moment of every load.
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: `window.__errs = [];
    addEventListener('error', e => __errs.push('error: ' + e.message));
    addEventListener('securitypolicyviolation', e => __errs.push('CSP: ' + e.violatedDirective + ' ' + e.blockedURI));
    const ce = console.error; console.error = (...a) => { __errs.push('console: ' + a.join(' ').slice(0, 200)); ce(...a); };` });
  for (const p of pages) {
    for (const w of widths) {
      await page.viewport(w);
      const start = Date.now();
      await page.goto(base + p.path, 1200);
      if (axe) await page.evaluate(axe + ';0');
      const r = await page.evaluate(PROBE);
      const errors = await page.evaluate(`window.__errs || []`);
      const { data } = await page.call('Page.captureScreenshot', { format: 'webp', quality: 80, captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: r.height, scale: 1 } });
      const file = `${p.name}-${DEVICE[w] ?? w}.webp`;
      fs.writeFileSync(path.join(out, file), Buffer.from(data, 'base64'));
      const failedRequests = await page.evaluate(`performance.getEntriesByType('resource').filter(e => e.responseStatus >= 400).map(e => e.name + ' ' + e.responseStatus)`);
      const row = { page: p.name, path: p.path, width: w, file, ms: Date.now() - start, overflow: r.overflow, noAlt: r.noAlt, errors, failedRequests, axe: r.axe ?? null };
      const bad = r.overflow.length || r.noAlt || errors.length || failedRequests.length || (r.axe && r.axe.length);
      if (bad) failures++;
      report.pages.push(row);
      process.stderr.write(`${bad ? 'FAIL' : 'ok  '} ${file}\n`);
    }
  }
} finally {
  await browser.close();
}

const ref = path.join('docs', 'reference', 'screenshots');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rows = report.pages.filter((r) => DEVICE[r.width]).map((r) => {
  const refFile = path.join(ref, r.file);
  const left = fs.existsSync(refFile) ? `<img src="../../reference/screenshots/${esc(r.file)}" alt="Reference ${esc(r.page)} ${r.width}px">` : '<p>No reference screenshot for this page.</p>';
  return `<section><h2>${esc(r.page)} — ${r.width}px ${r.overflow.length || r.noAlt || r.errors.length || r.failedRequests.length || r.axe?.length ? '<span class="bad">checks failed</span>' : '<span class="ok">checks passed</span>'}</h2><div class="pair"><figure>${left}<figcaption>Live site (saved reference)</figcaption></figure><figure><img src="${esc(r.file)}" alt="New ${esc(r.page)} ${r.width}px"><figcaption>New site</figcaption></figure></div></section>`;
}).join('\n');
fs.writeFileSync(path.join(out, 'compare.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Build check — ${esc(flags.group)}</title>
<style>body{margin:0;padding:16px;font:14px/1.4 system-ui,sans-serif;background:#f4f4f4;color:#111}section{margin:0 0 32px}h2{font-size:15px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:start}figure{margin:0;background:#fff;border:1px solid #ddd}figure img{display:block;width:100%;height:auto}figcaption{padding:6px 8px;font-size:12px;color:#444}.bad{color:#a00}.ok{color:#060}</style>
</head><body><h1>Build check — ${esc(flags.group)}</h1><p>Left: the live site as saved in the design reference. Right: the new site. Compare them at each width.</p>${rows}</body></html>\n`);
report.failures = failures;
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
process.stdout.write(JSON.stringify({ group: flags.group, checked: report.pages.length, failures, axe: report.axe }, null, 2) + '\n');
process.exit(failures ? 1 : 0);
