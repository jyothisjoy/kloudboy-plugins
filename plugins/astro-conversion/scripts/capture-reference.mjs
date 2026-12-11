#!/usr/bin/env node
// Captures the live site's design reference (runbook §5.1–5.2, 5.6) in a real Chrome:
// full-page screenshots at 1440 / 834 / 390 px, computed styles, motion hints (libraries,
// Elementor animations, transitions, keyframes), the logo, favicon and font files, and a
// side-by-side review page (saved screenshot left, live site right) for gate G2.
//
//   node capture-reference.mjs --pages "home=https://hotel.example/,room=https://hotel.example/room/deluxe/"
//                              [--origin https://hotel.example] [--widths 1440,834,390]
//
// One page per template group, given as full URLs (Git Bash on Windows rewrites arguments that start with /). Writes docs/reference/{screenshots/,assets/,computed-styles.json,
// motion-hints.json,side-by-side.html}. Read-only towards the live site. Needs Node 22+ and Chrome/Edge.

import fs from 'node:fs';
import path from 'node:path';
import { launch } from './lib/browser.mjs';

const flags = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const origin = (flags.origin ?? JSON.parse(fs.readFileSync(path.join('.astro-conversion', 'state.json'), 'utf8')).site.origin).replace(/\/$/, '');
if (!flags.pages) {
  process.stderr.write('Usage: node capture-reference.mjs --pages "home=https://hotel.example/,room=https://hotel.example/room/x/" [--origin https://hotel.example] [--widths 1440,834,390]\n');
  process.exit(1);
}
const pages = flags.pages.split(',').map((p) => p.split(/=(.*)/s)).map(([name, u]) => {
  const url = new URL(u.trim(), origin + '/');
  if (url.origin !== origin) throw new Error(`${u} is not on ${origin}`);
  return { name: name.trim(), path: url.pathname + url.search };
});
const widths = (flags.widths ?? '1440,834,390').split(',').map(Number);
const DEVICE = { 1440: 'desktop', 834: 'tablet', 390: 'mobile' };
const out = path.join('docs', 'reference');
for (const d of ['screenshots', 'assets']) fs.mkdirSync(path.join(out, d), { recursive: true });

// Scroll through the page so lazy images load and entrance animations finish, then back to the top.
const SCROLL = `(async () => {
  const step = Math.max(300, innerHeight * 0.7);
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) { scrollTo(0, y); await new Promise(r => setTimeout(r, 150)); }
  scrollTo(0, 0); await new Promise(r => setTimeout(r, 800));
  return Math.min(document.documentElement.scrollHeight, 16000);
})()`;

const PROBE = `(() => {
  const pick = (el) => { if (!el) return null; const s = getComputedStyle(el); return { fontFamily: s.fontFamily, fontSize: s.fontSize, lineHeight: s.lineHeight, fontWeight: s.fontWeight, letterSpacing: s.letterSpacing, textTransform: s.textTransform, color: s.color, backgroundColor: s.backgroundColor, borderRadius: s.borderRadius, boxShadow: s.boxShadow, padding: s.padding, transition: s.transition }; };
  const sel = { body: 'body', h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', p: 'p', link: 'main a, .elementor-widget-text-editor a, a', button: '.elementor-button, button, .button, input[type=submit]', header: 'header, .elementor-location-header', footer: 'footer, .elementor-location-footer', nav: 'nav a, .elementor-nav-menu a', input: 'input[type=text], input[type=email], textarea' };
  const roles = {}; for (const [k, q] of Object.entries(sel)) roles[k] = pick(document.querySelector(q));
  const tally = (f) => { const m = new Map(); for (const el of document.querySelectorAll('body *')) { if (!el.getClientRects().length) continue; const v = f(getComputedStyle(el)); if (v) m.set(v, (m.get(v) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([value, count]) => ({ value, count })); };
  const media = new Set(), fontFaces = [], keyframes = []; let blocked = 0;
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch { blocked++; continue; }
    const walk = (rs) => { for (const r of rs) {
      if (r.type === 4 && r.conditionText) media.add(r.conditionText);
      if (r.type === 5) { const base = r.parentStyleSheet?.href || location.href; fontFaces.push({ family: r.style.getPropertyValue('font-family').replace(/["']/g, ''), weight: r.style.getPropertyValue('font-weight'), style: r.style.getPropertyValue('font-style'), urls: [...r.style.getPropertyValue('src').matchAll(/url\\(["']?([^"')]+)/g)].map(m => { try { return new URL(m[1], base).href; } catch { return null; } }).filter(Boolean) }); }
      if (r.type === 7) keyframes.push(r.name);
      if (r.cssRules && r.type !== 7) walk(r.cssRules);
    } };
    walk(rules);
  }
  const settings = [...document.querySelectorAll('[data-settings]')].map(e => { try { return JSON.parse(e.dataset.settings); } catch { return {}; } });
  const logo = document.querySelector('.custom-logo, header img, .elementor-location-header img, img[class*=logo]');
  const icon = document.querySelector('link[rel~="icon"]');
  return {
    roles,
    colors: tally(s => s.color),
    backgrounds: tally(s => s.backgroundColor !== 'rgba(0, 0, 0, 0)' ? s.backgroundColor : null),
    fonts: tally(s => s.fontFamily),
    radii: tally(s => s.borderRadius !== '0px' ? s.borderRadius : null),
    shadows: tally(s => s.boxShadow !== 'none' ? s.boxShadow : null),
    containers: tally(s => s.maxWidth.endsWith('px') ? s.maxWidth : null),
    breakpoints: [...media].slice(0, 40),
    fontFaces,
    blockedStylesheets: blocked,
    motion: {
      libraries: Object.fromEntries(['gsap', 'ScrollTrigger', 'Flickity', 'Swiper', 'AOS', 'lottie', 'jarallax', 'Lenis'].map(k => [k, !!window[k]])),
      elementorEntrance: [...new Set(settings.map(d => d._animation || d.animation).filter(Boolean))],
      elementorMotionFx: settings.filter(d => Object.keys(d).some(k => k.startsWith('motion_fx'))).length,
      sticky: settings.filter(d => d.sticky).length,
      popups: document.querySelectorAll('[data-elementor-type="popup"]').length,
      sliders: document.querySelectorAll('.swiper, .flickity-enabled, .elementor-slides, .slick-slider').length,
      videoBackgrounds: document.querySelectorAll('video[autoplay], .elementor-background-video-container').length,
      keyframes: [...new Set(keyframes)],
      transitions: tally(s => s.transitionDuration !== '0s' ? s.transitionProperty + ' ' + s.transitionDuration + ' ' + s.transitionTimingFunction : null),
      animations: tally(s => s.animationName !== 'none' ? s.animationName + ' ' + s.animationDuration + ' ' + s.animationTimingFunction : null),
    },
    assets: { logo: logo ? (logo.currentSrc || logo.src) : null, favicon: icon ? icon.href : null, loadedFonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, '') + ' ' + f.weight + ' ' + f.style) },
  };
})()`;

// --- framing: the side-by-side page shows the live site in an iframe only where the site allows it ---
const head = await fetch(`${origin}/`, { redirect: 'follow' }).catch(() => null);
const xfo = head?.headers.get('x-frame-options') ?? '';
const csp = head?.headers.get('content-security-policy') ?? '';
const framable = !xfo && !/frame-ancestors\s+('none'|'self')/i.test(csp);
await head?.body?.cancel();

const browser = await launch();
const styles = { origin, at: new Date().toISOString(), framable, pages: {} };
const motion = {};
const shots = [];
try {
  const page = await browser.newPage();
  for (const p of pages) {
    for (const w of widths) {
      await page.viewport(w);
      await page.goto(origin + p.path);
      const height = await page.evaluate(SCROLL);
      if (w === widths[0]) {
        const probe = await page.evaluate(PROBE);
        motion[p.name] = probe.motion;
        delete probe.motion;
        styles.pages[p.name] = { path: p.path, ...probe };
      }
      const { data } = await page.call('Page.captureScreenshot', { format: 'webp', quality: 80, captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height, scale: 1 } });
      const file = `${p.name}-${DEVICE[w] ?? w}.webp`;
      fs.writeFileSync(path.join(out, 'screenshots', file), Buffer.from(data, 'base64'));
      shots.push({ page: p.name, width: w, file, height });
      process.stderr.write(`${file} (${height}px)\n`);
    }
  }
} finally {
  await browser.close();
}

// --- assets: the owner's logo, favicon and font files ---
const assets = {};
const wanted = new Set();
for (const s of Object.values(styles.pages)) {
  if (s.assets.logo) wanted.add(s.assets.logo);
  if (s.assets.favicon) wanted.add(s.assets.favicon);
  for (const f of s.fontFaces) f.urls.filter((u) => /\.(woff2?|ttf|otf)(\?|$)/i.test(u)).forEach((u) => wanted.add(u));
}
for (const url of wanted) {
  try {
    const res = await fetch(url);
    if (!res.ok) continue;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) continue;
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop()).replace(/[^\w.-]/g, '_');
    fs.writeFileSync(path.join(out, 'assets', name), buf);
    assets[url] = `assets/${name}`;
  } catch {}
}
styles.assets = assets;

fs.writeFileSync(path.join(out, 'computed-styles.json'), JSON.stringify(styles, null, 2) + '\n');
fs.writeFileSync(path.join(out, 'motion-hints.json'), JSON.stringify(motion, null, 2) + '\n');

// --- side-by-side review page (gate G2) ---
const first = Object.values(styles.pages)[0];
const swatches = [...new Map([...(first?.colors ?? []), ...(first?.backgrounds ?? [])].map((c) => [c.value, c])).values()].slice(0, 16);
const faces = Object.values(styles.pages).flatMap((s) => s.fontFaces).filter((f) => f.urls.some((u) => assets[u]));
const families = [...new Set((first?.fonts ?? []).map((f) => f.value.split(',')[0].replace(/["']/g, '').trim()))].slice(0, 6);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Design reference — ${esc(origin)}</title>
<style>
${faces.map((f) => `@font-face{font-family:"${esc(f.family)}";font-weight:${esc(f.weight || 'normal')};font-style:${esc(f.style || 'normal')};src:url("${esc(assets[f.urls.find((u) => assets[u])])}")}`).join('\n')}
body{margin:0;font:14px/1.4 system-ui,sans-serif;color:#111;background:#f4f4f4}
header{position:sticky;top:0;z-index:2;background:#fff;border-bottom:1px solid #ddd;padding:10px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}
button{font:inherit;padding:6px 12px;border:1px solid #999;background:#fff;border-radius:4px;cursor:pointer}
button[aria-pressed=true]{background:#111;color:#fff;border-color:#111}
main{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px}
.col h2{font-size:13px;margin:0 0 6px}.frame{overflow:hidden;background:#fff;border:1px solid #ddd}
.frame img{display:block;transform-origin:0 0}.frame iframe{border:0;transform-origin:0 0;display:block}
section.tokens{padding:12px 16px}.sw{display:inline-block;margin:4px;text-align:center;font-size:11px;width:110px}
.sw span{display:block;height:44px;border:1px solid #ccc;border-radius:4px}
.spec{margin:8px 0;font-size:28px}.spec small{display:block;font:12px system-ui;color:#555}
</style></head><body>
<header>
  <strong>Design reference — ${esc(origin)}</strong>
  <label>Page <select id="page">${pages.map((p) => `<option value="${esc(p.name)}" data-path="${esc(p.path)}">${esc(p.name)} (${esc(p.path)})</option>`).join('')}</select></label>
  <span role="group" aria-label="Device">${widths.map((w, i) => `<button data-w="${w}" aria-pressed="${i === 0}">${w}px</button>`).join('')}</span>
  <span>Left: saved screenshot · Right: ${framable ? 'live site' : 'live site cannot be framed — <a id="live" target="_blank" rel="noopener">open it in a new tab</a>'}</span>
</header>
<main>
  <div class="col"><h2>Saved reference</h2><div class="frame" id="left"><img id="shot" alt="Saved screenshot"></div></div>
  <div class="col"><h2>Live site</h2><div class="frame" id="right">${framable ? '<iframe id="frame" title="Live site"></iframe>' : ''}</div></div>
</main>
<section class="tokens"><h2>Colours (most used)</h2>${swatches.map((c) => `<div class="sw"><span style="background:${esc(c.value)}"></span>${esc(c.value)}</div>`).join('')}
<h2>Fonts</h2>${families.map((f) => `<p class="spec" style="font-family:'${esc(f)}'">The quick brown fox jumps over the lazy dog<small>${esc(f)}</small></p>`).join('')}</section>
<script>
const DEVICE = ${JSON.stringify(DEVICE)}, origin = ${JSON.stringify(origin)};
let w = ${widths[0]};
function show() {
  const opt = document.getElementById('page').selectedOptions[0];
  const col = document.getElementById('left').clientWidth, scale = Math.min(1, col / w);
  const img = document.getElementById('shot');
  img.src = 'screenshots/' + opt.value + '-' + (DEVICE[w] || w) + '.webp';
  img.style.width = w + 'px'; img.style.transform = 'scale(' + scale + ')';
  img.onload = () => { document.getElementById('left').style.height = img.naturalHeight * scale + 'px'; };
  const frame = document.getElementById('frame'), live = document.getElementById('live');
  if (frame) { frame.src = origin + opt.dataset.path; frame.style.width = w + 'px'; frame.style.height = '3000px'; frame.style.transform = 'scale(' + scale + ')'; document.getElementById('right').style.height = 3000 * scale + 'px'; }
  if (live) live.href = origin + opt.dataset.path;
  document.querySelectorAll('button[data-w]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.w === w)));
}
document.getElementById('page').onchange = show;
document.querySelectorAll('button[data-w]').forEach(b => b.onclick = () => { w = +b.dataset.w; show(); });
addEventListener('resize', show); show();
</script></body></html>
`;
fs.writeFileSync(path.join(out, 'side-by-side.html'), html);
process.stdout.write(JSON.stringify({ origin, framable, screenshots: shots.length, assets: Object.keys(assets).length, pages: pages.map((p) => p.name) }, null, 2) + '\n');
