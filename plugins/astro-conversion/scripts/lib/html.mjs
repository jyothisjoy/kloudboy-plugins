// Reads the SEO-relevant parts of a page's HTML with regular expressions (no dependencies).

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', copy: '©', reg: '®', trade: '™', laquo: '«', raquo: '»', middot: '·', bull: '•' };

export function decode(s) {
  return (s ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m);
}

const text = (s) => decode((s ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((v) => v !== undefined);

function metas(html) {
  const out = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attr(tag, 'name') ?? attr(tag, 'property'))?.toLowerCase();
    if (key && !(key in out)) out[key] = decode(attr(tag, 'content') ?? '');
  }
  return out;
}

export function seo(html, baseUrl) {
  const m = metas(html);
  const canonicalTag = [...html.matchAll(/<link\b[^>]*>/gi)].map((x) => x[0]).find((t) => /rel\s*=\s*["']?canonical/i.test(t));
  const types = [];
  for (const [, json] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (n) => {
        if (Array.isArray(n)) return n.forEach(walk);
        if (n && typeof n === 'object') {
          if (n['@type']) types.push(...[].concat(n['@type']));
          if (n['@graph']) walk(n['@graph']);
        }
      };
      walk(JSON.parse(json));
    } catch { types.push('(invalid JSON-LD)'); }
  }
  const canonical = canonicalTag ? attr(canonicalTag, 'href') : '';
  // hreflang alternates (Polylang, Rank Math): { "en": "https://…/", "ar": "https://…/ar/", "x-default": … }
  const alternates = {};
  for (const [t] of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/rel\s*=\s*["']?alternate/i.test(t)) continue;
    const lang = attr(t, 'hreflang');
    const href = attr(t, 'href');
    if (lang && href && !(lang.toLowerCase() in alternates)) alternates[lang.toLowerCase()] = new URL(decode(href), baseUrl).href;
  }
  const htmlTag = html.match(/<html\b[^>]*>/i)?.[0] ?? '';
  return {
    title: text(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]),
    description: m['description'] ?? '',
    canonical: canonical ? new URL(decode(canonical), baseUrl).href : '',
    robots: m['robots'] ?? '',
    h1: text(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]),
    og: { title: m['og:title'] ?? '', description: m['og:description'] ?? '', image: m['og:image'] ?? '', type: m['og:type'] ?? '' },
    twitterCard: m['twitter:card'] ?? '',
    published: m['article:published_time'] ?? '',
    modified: m['article:modified_time'] ?? '',
    jsonLdTypes: [...new Set(types)].sort(),
    lang: (attr(htmlTag, 'lang') ?? '').toLowerCase(),
    dir: (attr(htmlTag, 'dir') ?? '').toLowerCase(),
    alternates: Object.fromEntries(Object.entries(alternates).sort()),
  };
}

export function links(html, baseUrl) {
  const out = new Set();
  for (const [, href] of html.matchAll(/<a\b[^>]*\shref\s*=\s*["']([^"'#]+)/gi)) {
    try { out.add(new URL(decode(href), baseUrl).href); } catch {}
  }
  return [...out];
}

export function images(html, baseUrl) {
  const out = new Set();
  const add = (u) => { try { out.add(new URL(decode(u.trim().split(/\s+/)[0]), baseUrl).href); } catch {} };
  for (const [, src] of html.matchAll(/<img\b[^>]*\ssrc\s*=\s*["']([^"']+)/gi)) add(src);
  for (const [, set] of html.matchAll(/\ssrcset\s*=\s*["']([^"']+)/gi)) set.split(',').forEach(add);
  return [...out];
}
