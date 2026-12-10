# An editable site: EmDash on a Docker host

The default conversion is a static site: the team cannot change it without a developer. When the
person wants their team to edit content themselves (add and change offers, rooms, facilities,
pages and short texts), the site is built on [EmDash](https://emdashcms.com) instead: an Astro
CMS whose admin runs in the same Node server as the site, with its content in SQLite and its
images in a folder, both on one Docker volume. It runs on any Docker host; the steps below are
written for Dokploy.

Every hotel site gets the same content model (`scripts/lib/emdash-hotel.mjs`), so the admin looks
the same on every site and a fix to the template helps them all:

| Collection | What editors change | WordPress types it imports |
|---|---|---|
| Offers | title, summary, image, discount label, promo code, valid from and until, booking link, text, terms and conditions, order | `offer`, `offers`, `special_offer`, `package` |
| Rooms | title, summary, main image, gallery, guests, size, bed, amenities, booking link, text, order | `hotel_room`, `room`, `rooms`, `accommodation` |
| Facilities | title, summary, image, gallery, opening hours, booking link, text | `facility`, `service`, `restaurant`, `meeting` |
| Surroundings | title, summary, image, distance, text | `hotel_surrounding`, `destination`, `attraction` |
| Pages, Blog | title, summary, image, text | `page`, `post` |
| Site text | one short text per key and language, used by the page layouts | (from `--site-text`) |

Every collection has drafts, revisions, preview and an SEO panel, and every entry exists once per
language with its translations linked. Another WordPress type becomes a collection of its own with
the page fields. The admin is at `/_emdash/admin`; comments, widgets, sections, bylines and the
importer are hidden from its menu.

## 1. Read the content (read-only)

The capture's MCP step with `--content` keeps each post's content as well:

    node $KIT/skills/capture-site/scripts/wp-mcp.mjs $LIVE --out capture --claude-config <server> --content

## 2. Scaffold the site and build the import

    node $KIT/skills/convert-site/scripts/init-emdash.mjs --dir $SITE --capture capture

This copies `templates/emdash` into `SITE` and writes, from `capture/wp-mcp/`:

- `seed/seed.json`: the content model, every published post in every language (translations
  linked to their default-language source), the menus per theme location and language, the
  exact-match redirects to this site, and the site title and tagline. Images are referenced by
  their WordPress URL and copied into the site's uploads at import.
- `seed/seo.json`: the SEO title, description, canonical, image and noindex of every entry whose
  values are literal text (a title template with `%variables%` is left to EmDash's own default).
- `src/emdash-routes.json`: the languages, each collection's URL prefix (the folder most of its
  WordPress URLs share, such as `/room/`), and the exact WordPress path of every entry the prefix
  does not give, so every old URL still answers.
- `emdash-import-report.json`: counts, and everything left out or worth a look, with the reason:
  regex and off-site redirects (make them host rules), a second translation of one post in one
  language (imported unlinked), posts with no content.

Text comes from the post content WordPress stores for Elementor pages, converted to rich text:
headings, paragraphs, lists, links, bold and italic and images. On rooms, offers and facilities
the booking link becomes the booking field and its button leaves the text; a room's amenities
list (the list under the amenities heading, in any language) becomes the amenities field, with
guests, size and bed type read from the text; images become the gallery; the "other rooms"
section at the end is cut. Values that do not change between languages (guests, size, promo
code, dates, booking link) are filled from the source language where a translation lacks them.
Elementor layouts themselves do not import: the page templates in `src/` lay the fields out.

Generate the encryption key once per site and keep it outside the repository:

    npx emdash secrets generate

## 3. Run it locally

    cd $SITE && npm install && npm run import && npm run dev

`npm run import` applies the seed (migrations, content, menus, redirects, image downloads), then
the SEO fields, into `data/`. It is safe to run again: what exists is skipped. The first visit to
`/_emdash/admin` runs the setup wizard, which creates the first admin; invite the team from the
admin's Users page. `IMPORT_SKIP_MEDIA=1` (or `--skip-media`) keeps images on the old site's URLs
for a quick look.

## 4. Templates

`src/pages/[...path].astro` answers every URL: the kept WordPress paths first, then
`/<language>/<prefix>/<slug>/`, and a bare prefix (`/offers/`) lists that collection (offers past
their end date are left out). `src/components/Room.astro`, `Offer.astro` and `Entry.astro` render
the fields; `src/layouts/Base.astro` carries the language and direction, the SEO tags, hreflang,
the main menu and the language switcher. Replace their markup with the site's own header, footer
and sections, built the way `build-rules.md` says. Short texts in a layout go through
`textFor(locale)` from `src/lib/text.mjs`: `t('home.hero.title', '<the text the live page has>')`
shows the live text until an editor saves a Site text entry with that key.

The parity gates compare text and head tags with the capture as on a static build. Pages whose
layout is now a template differ where the template differs; each difference is an exception with
the reason "template for editable content", never a softened gate.

## 5. Deploy on Dokploy

The template's `Dockerfile` builds the site and runs `node scripts/start.mjs`: on a volume with no
completed import it imports `seed/`, then starts the server on port 4321. `/health` answers 200.

1. Push `SITE` to its repository, with the `package-lock.json` that `npm install` wrote (the
   image installs with `npm ci`). In Dokploy, create a project, then a **Docker Compose** service
   from the repository (`compose.yaml`), or an **Application** with build type Dockerfile and a
   volume mount at `/app/data`.
2. Environment: `EMDASH_SITE_URL` (the staging URL first), `EMDASH_ENCRYPTION_KEY`,
   `PUBLIC_INDEXABLE=false` until launch. Set them in Dokploy's Environment tab, never in the
   repository.
3. Domain: the staging host, port 4321, HTTPS on. Deploy, then open `/_emdash/admin` once to create
   the first admin.
4. Back up the volume (Dokploy's volume backups to S3-compatible storage, daily): it holds the
   database and every uploaded image. A rebuild never touches it.

At launch, add the production domain, set `EMDASH_SITE_URL` to it and `PUBLIC_INDEXABLE=true`, and
redeploy. DNS stays the person's to move, as in `runbook.md`.

## What this does not do

- Elementor layouts, popups and forms are rebuilt in the templates, not imported.
- Redirects with regex or partial matches are listed, not imported: add them as host rules
  (Dokploy's Redirects tab, or Traefik middleware) or as EmDash redirects by hand.
- Taxonomies and comments are not imported.
