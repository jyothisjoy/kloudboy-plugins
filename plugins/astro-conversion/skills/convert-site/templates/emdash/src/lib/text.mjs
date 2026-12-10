// Site text: short texts in the page layouts that the team can change in the admin (Site text).
// A layout asks for text('home.hero.title', 'The text the page had in WordPress'); the fallback is
// shown until an editor saves a text with that key in that language.
import { getEmDashCollection } from 'emdash';
import { defaultLocale } from './routes.mjs';

const cache = new Map();

export async function siteText(locale) {
  if (!cache.has(locale)) {
    cache.set(locale, (async () => {
      const map = new Map();
      for (const loc of [defaultLocale, locale]) {
        const { entries } = await getEmDashCollection('site_text', { locale: loc, status: 'published' });
        for (const e of entries ?? []) map.set(e.data.key, e.data.text);
      }
      return map;
    })());
    setTimeout(() => cache.delete(locale), 30_000).unref?.();
  }
  return cache.get(locale);
}

export async function textFor(locale) {
  const map = await siteText(locale);
  return (key, fallback = '') => map.get(key) ?? fallback;
}
