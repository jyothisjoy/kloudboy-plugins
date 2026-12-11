// Reads a site's sitemaps: robots.txt Sitemap lines, then the usual WordPress locations,
// following sitemap indexes. Returns page URLs and image URLs, each with the sitemap it came from.
import { get } from './http.mjs';
import { decode } from './html.mjs';

const CANDIDATES = ['/sitemap_index.xml', '/sitemap.xml', '/wp-sitemap.xml'];

export async function readSitemaps(origin, opts = {}) {
  const robots = await get(`${origin}/robots.txt`, opts);
  const roots = [...robots.text.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]);
  const queue = roots.length ? roots : CANDIDATES.map((p) => origin + p);
  const seen = new Set();
  const pages = new Map();
  const images = new Map();
  const sitemaps = [];
  while (queue.length) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    const res = await get(url, opts);
    if (res.status !== 200 || !/<(urlset|sitemapindex)\b/.test(res.text)) continue;
    sitemaps.push(url);
    const name = url.split('/').pop();
    if (/<sitemapindex\b/.test(res.text)) {
      for (const [, loc] of res.text.matchAll(/<sitemap>[\s\S]*?<loc>\s*([^<]+?)\s*<\/loc>/g)) queue.push(decode(loc));
      continue;
    }
    for (const [, block] of res.text.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = block.match(/<loc>\s*([^<]+?)\s*<\/loc>/)?.[1];
      const media = (n) => /^(image|video|news)-/.test(n ?? '');
      if (loc && (!pages.has(decode(loc)) || media(pages.get(decode(loc))))) pages.set(decode(loc), name);
      for (const [, img] of block.matchAll(/<image:loc>\s*([^<]+?)\s*<\/image:loc>/g)) images.set(decode(img), name);
    }
  }
  return { sitemaps, pages, images };
}
