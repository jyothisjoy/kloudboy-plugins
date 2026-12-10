// URL <-> entry, from src/emdash-routes.json: locales, each collection's URL prefix, the home page,
// and the exact WordPress paths the prefixes do not give.
import routes from '../emdash-routes.json';

export const config = routes;
export const defaultLocale = routes.defaultLocale;
export const locales = routes.locales;
const codes = new Set(routes.locales.map((l) => l.code));
const slash = (p) => (routes.trailingSlash === 'never' ? p.replace(/(.)\/$/, '$1') : p.endsWith('/') ? p : `${p}/`);

export const localeInfo = (code) => routes.locales.find((l) => l.code === code) ?? { code, name: code, rtl: false };

// { locale, collection, slug } for a request path, or null.
export function resolvePath(pathname) {
  let path = decodeURIComponent(pathname);
  if (!path.endsWith('/')) path += '/';
  const exact = routes.paths?.[path];
  if (exact) return exact;
  let locale = defaultLocale;
  const first = path.split('/')[1];
  if (first && first !== defaultLocale && codes.has(first)) {
    locale = first;
    path = path.slice(first.length + 1) || '/';
  }
  if (path === '/') return { locale, ...routes.home };
  // The longest prefix wins, so /room/x/ goes to rooms before pages takes /x/.
  const prefixes = Object.entries(routes.collections).sort((a, b) => b[1].prefix.length - a[1].prefix.length);
  for (const [collection, { prefix }] of prefixes) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length).replace(/\/$/, '');
    if (rest && !rest.includes('/')) return { locale, collection, slug: rest };
  }
  return null;
}

const exactByEntry = new Map(Object.entries(routes.paths ?? {}).map(([p, e]) => [`${e.collection}|${e.locale}|${e.slug}`, p]));

// The public path of an entry.
export function pathFor(collection, slug, locale = defaultLocale) {
  const exact = exactByEntry.get(`${collection}|${locale}|${slug}`);
  if (exact) return slash(exact);
  const lead = locale === defaultLocale ? '' : `/${locale}`;
  if (collection === routes.home.collection && slug === routes.home.slug) return slash(`${lead}/`);
  const prefix = routes.collections[collection]?.prefix ?? `/${collection}/`;
  return slash(`${lead}${prefix}${encodeURIComponent(slug)}/`);
}
