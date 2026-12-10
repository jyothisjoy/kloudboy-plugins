// The site and its EmDash admin in one Node server. Locales, the default locale and the URL
// prefixes come from src/emdash-routes.json, which the WordPress import writes.
import { readFileSync } from 'node:fs';
import node from '@astrojs/node';
import react from '@astrojs/react';
import { formsPlugin } from '@emdash-cms/plugin-forms';
import { defineConfig } from 'astro/config';
import emdash, { local } from 'emdash/astro';
import { sqlite } from 'emdash/db';
import { emdashSmtp } from 'emdash-smtp';

const routes = JSON.parse(readFileSync(new URL('./src/emdash-routes.json', import.meta.url), 'utf8'));
const dataDir = process.env.DATA_DIR ?? './data';
const codes = routes.locales.map((l) => l.code);

export default defineConfig({
  site: process.env.EMDASH_SITE_URL ?? routes.origin,
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  // 'ignore': EmDash's admin and API answer without a trailing slash. The public catch-all route
  // adds the slash itself (301), so public URLs keep the WordPress form.
  trailingSlash: 'ignore',
  i18n: {
    defaultLocale: routes.defaultLocale,
    locales: codes,
    routing: { prefixDefaultLocale: false },
    fallback: Object.fromEntries(codes.filter((c) => c !== routes.defaultLocale).map((c) => [c, routes.defaultLocale])),
  },
  integrations: [
    react(),
    emdash({
      database: sqlite({ url: `file:${dataDir}/emdash.db` }),
      storage: local({ directory: `${dataDir}/uploads`, baseUrl: '/_emdash/api/media/file' }),
      // The team edits offers, rooms, facilities, pages and site text; the rest stays out of the way.
      admin: { hiddenNavItems: ['comments', 'widgets', 'sections', 'bylines', 'import'] },
      // Forms (imported from WordPress) and the email that sends their notifications: the SMTP
      // server and its login are entered in the admin, never in the repository.
      plugins: [formsPlugin({ defaultSpamProtection: 'honeypot' }), emdashSmtp()],
    }),
  ],
});
