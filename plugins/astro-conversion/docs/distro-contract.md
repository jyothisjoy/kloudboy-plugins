# MetaHotels distro contract

What the `setup`, `migrate`, `build`, `integrate`, `harden` and `deploy` commands expect from the MetaHotels EmDash distro (`MetaXemdash`, D14). The plugin relies on nothing else. **Status: approved (D16, D17; 11 Dec 2026); met by distro `v2.0.1` (D19, 12 Dec 2026)** — the distro proves it with its own `contract:check`; anything that changes is changed here first.

## 1. Delivery

- A git repository (`https://github.com/jyothisjoy/MetaXemdash`, D19), tagged with semantic versions (`v2.0.1`). `setup` creates a project with `git clone --depth 1 --branch <tag> <repo> <dir>`, then removes `.git` and starts a fresh history. The tag becomes `distroVersion` in the state file.
- Node 22.23.4+ (EmDash's minimum), npm, Astro (Node standalone adapter), EmDash, PostgreSQL (`pg`) (D5).
- No secrets in the repository. `.env.example` lists every variable; real values are entered by the owner (Dokploy or local `.env`, gitignored).

## 2. Site configuration: `metahotels.config.json`

One file in the project root, read by the distro at build and run time:

```json
{
  "site": { "origin": "https://hotel.example", "name": "Hotel Example", "locale": "en", "timezone": "Asia/Dubai" },
  "languages": { "default": "en", "prefixDefault": false,
                 "list": [{ "code": "en", "dir": "ltr" }, { "code": "ar", "dir": "rtl" }] },
  "contentTypes": { "hotel": false, "hotel_room": true, "offer": true, "facility": true, "hotel_surrounding": false,
                    "destination": false, "restaurant": true, "meeting": false, "career": false },
  "features": { "forms": true, "popups": true, "mirai": true, "123compare": false, "search": true,
                "analytics": true, "rss": true, "comments": false },
  "blogPrefix": "blog",
  "urlPatterns": { "hotel_room": "/room/{slug}", "offer": "/offer/{slug}" }
}
```

`setup` writes it from the state file's `scope` and the URL inventory. A disabled type or feature is absent from the public site, the admin and the sitemap. `languages.list` is every kept language (D17), default first; `prefixDefault` says whether the default language's URLs carry its prefix too. `urlPatterns` are written without the language prefix: `/room/{slug}` serves `/room/x/` and `/ar/room/x/`. `blogPrefix` may be empty: posts then live at `/{slug}` next to the pages, and a root URL is tried as a post, then as a page.

## 3. Scripts (`package.json`)

| Script | Does | Exit |
|---|---|---|
| `npm run db:migrate` | Applies EmDash's migrations and the distro's content model to `DATABASE_URL` (all metahotels-core collections, taxonomies, fields; mapping doc §1–3); a new site starts in staging mode. Run before the first start and after every distro update | 0 when the schema is current |
| `npm run distro:check` | Validates `metahotels.config.json` and prints the enabled types and features as JSON | 0 when valid |
| `npm run distro:import -- <dir>` | Upserts the payloads in `<dir>` (§4) by collection + slug + language straight into `DATABASE_URL`; `--dry-run` prints what would change; `--image-map <file>` (default `docs/image-map.csv`); refuses to run without `--backup-taken`. A second run reports unchanged items as `unchanged` | 0 when every payload loaded; prints counts as JSON (`created`, `updated`, `unchanged`, `failed`, `media`, `unmappedMedia`, `ignoredFields`) |
| `npm run distro:push -- <site-url> <dir>` | Sends the same payloads and media to a deployed site's import API (staging or production), authenticated with `IMPORT_TOKEN` from `.env` (an API token the owner creates in that site's admin); same upsert, counts, `--dry-run` and `--image-map`. Items that already exist are always sent again and reported as `updated` | 0 when every payload loaded |
| `npm run redirects:load -- docs/redirects.csv [<site-url>]` | Upserts the redirects into EmDash Redirects (D2), locally or on a deployed site (with `IMPORT_TOKEN`) | 0; prints counts |
| `npm run contract:check -- <site-url> [<dir>]` | Checks a running site against §5, using the payloads in `<dir>` as the expected content | 0 when every check passes; prints JSON |
| `npm run dev`, `npm run build`, `npm start` | Astro dev server, production build, Node server | build: 0 errors, 0 warnings |

`IMPORT_TOKEN` scopes: `content:read content:write media:read media:write schema:read taxonomies:manage`, plus `settings:manage` for `redirects:load`.

## 4. Import payloads

One JSON file per item and language at `migration/out/<collection>/<lang>/<slug>.json`:

```json
{
  "collection": "hotel_room",
  "slug": "deluxe-king",
  "lang": "en",
  "translationKey": "/room/deluxe-king/",
  "status": "published",
  "publishedAt": "2025-03-01T10:00:00+04:00",
  "data": { "title": "Deluxe King", "content": "<p>Cleaned HTML…</p>", "excerpt": "",
            "room_occupancy_adults": 2, "selected_hotel": { "ref": "hotel", "slug": "main-hotel" } },
  "terms": { "hotel_category": ["suites"] },
  "featuredImage": "media/deluxe-king.jpg",
  "seo": { "title": "Exact old <title>", "description": "Exact old description", "canonical": null, "noindex": false, "ogImage": "media/deluxe-king.jpg" },
  "oldUrl": "https://hotel.example/room/deluxe-king/"
}
```

- `collection` is the WordPress post type, except `posts` and `pages` (for `post` and `page`).
- The home page is the `pages` item with slug `home` in each language; it is served at `/` and `/<lang>/`.
- References are `{ "ref": "<collection>", "slug": "<slug>" }`: `selected_hotel` points at a `hotel`, and an item of a hierarchical type (`pages`, `facility`, `destination`) names its parent as `data.parent` (e.g. `/facility/spa/massage/` → `{ "ref": "facility", "slug": "spa" }`). The target must be in the same import or already on the site.
- Keys in `data` that the model does not have are skipped and listed in `ignoredFields`; whole numbers may arrive as text.
- `lang` is the item's language; `translationKey` is the old path of its default-language version, the same for every translation of one item, so the importer links them (an item with no default-language version uses its own path). Slugs may repeat across languages.
- `content` is cleaned HTML (D3), stored in a trusted HTML block and rendered through a sanitiser.
- Field names are the metahotels-core meta keys without the leading underscore and without `_meta_key` (mapping doc §3).
- Media paths are relative to `migration/` and uploaded by the importer. `content` still holds the old absolute media URLs: the importer rewrites each one through `docs/image-map.csv` (`old_url,new_asset[,alt,status]`; rows without `new_asset` are media broken on the live site) and reports any URL it cannot map.
- Comments, when in scope, are in `migration/raw/comments.json` (gitignored), approved comments only.

## 5. Runtime

- `GET /healthz` answers 200 with `{ "ok": true, "db": true }` when the app and database are up (Dokploy health check).
- The `<title>` is the stored SEO title exactly (no site-name suffix).
- Each language at its old URLs: `<html lang="<code>" dir="ltr|rtl">`, `<link rel="alternate" hreflang>` for every kept translation, a menu per language, a language switcher, a sitemap that lists every language, and right-to-left layout for `rtl` languages.
- `/rss.xml` when `rss` is on; `/sitemap.xml` index; `/robots.txt`; staging mode (`noindex`) until "Go live".
- Security headers and a CSP built from the enabled features (each integration lists its domains).
- `Dockerfile` (Debian slim) builds the app; `docker build` needs no secrets. At run time the app needs `DATABASE_URL` and `EMDASH_ENCRYPTION_KEY`, and a volume on `/app/uploads` for the media. The site origin comes from `metahotels.config.json`, not from an environment value.
- Integrations (D10) come to the distro as admin settings in later releases (D18); until a release lists one in its README, `integrate` builds it in the project.
