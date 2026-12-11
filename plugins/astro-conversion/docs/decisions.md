# astro-conversion — decisions

Decisions taken while turning [`runbook.md`](runbook.md) into the plugin. Newest first. A decision here overrides the runbook.

---

## D19 — The distro is released; contract details from building it (12 Dec 2026)

The MetaHotels distro is built and released: `https://github.com/jyothisjoy/MetaXemdash`, tags `v2.0.0` and `v2.0.1` (the owner chose 2.0.0 for the first release). This replaces D14's "no remote yet"; `setup` takes the newest tag. Building it to [`distro-contract.md`](distro-contract.md) fixed these details, now in the contract:
- payload collections are the WordPress post types, except `posts` and `pages`;
- hierarchical items name their parent as `data.parent` (`{ ref, slug }`), like `selected_hotel`, which `migrate` records as the hotel's slug;
- the home page is the `pages` item with slug `home`;
- `--image-map` on import and push; `image-map.csv` may carry `alt,status`;
- `IMPORT_TOKEN` scopes, plus `settings:manage` for redirects;
- `distro:push` reports existing items as `updated` (the site keeps no import fingerprints);
- an empty `blogPrefix` puts posts at `/{slug}`;
- `contract:check` proves a running site against the contract;
- at run time: `DATABASE_URL`, `EMDASH_ENCRYPTION_KEY`, a volume on `/app/uploads`, and `db:migrate` before the first start.

## D18 — Integrations live in the distro, edited by editors in the admin (12 Dec 2026)

The owner wants editors to change integration settings themselves, as they do today in WordPress (metahotels-core's MetaHotels settings and Brevo pages). So the D10 integrations become part of the distro as EmDash admin settings and collections (Brevo, reCAPTCHA, popups, Mirai, 123compare, forms, search), each off while its settings are empty, with secrets encrypted by `EMDASH_ENCRYPTION_KEY`. They arrive in distro releases after `v2.0.1`. Until a release lists a feature in its README, `integrate` builds that feature in the project to the same checklist; once it does, `integrate` switches it on, configures it and styles it instead.

---

## D17 — Multilingual sites move with every language (11 Dec 2026)

Found on the first pilot (a hotel site in seven languages through Polylang, one of them Arabic, right-to-left). Every language the site serves moves, at the same URLs: the default language as it is today (usually without a prefix) and each other language under its `/<lang>/` prefix. Translations stay linked to each other, and each page keeps its `<html lang>`, its direction (`rtl` for Arabic) and its hreflang alternates.

- `scope` asks which languages to keep (`lang:<code>=yes|no|default`); the default language is always kept. A dropped language's URLs 301 to the same page in the default language (decided in `url-decisions`).
- The inventory records each URL's language; `verify:seo` compares `lang`, `dir` and hreflang (dropped languages excepted).
- Import payloads carry `lang` and `translationKey` (the old path of the default-language version) and live at `migration/out/<collection>/<lang>/<slug>.json`; `metahotels.config.json` lists the languages ([`distro-contract.md`](distro-contract.md) §2, §4, §5).
- The distro renders per-language routes, menus, a language switcher, hreflang, a per-language sitemap and RTL layout. Build checks include one page per language direction.

## D16 — The plugin talks to the distro through a written contract (11 Dec 2026)

The commands from `setup` on depend on the distro. So that the plugin can be built before the distro exists, [`distro-contract.md`](distro-contract.md) fixes what the distro provides:
- delivery by git tag;
- `metahotels.config.json` for enabled types and features;
- the npm scripts `db:migrate`, `distro:check`, `distro:import`, `redirects:load`;
- the import payload format;
- `/healthz`.

The plugin's migration scripts write payloads in that format; the distro loads them. **Status:** approved by the owner on 11 Dec 2026, together with D17. The distro's spike may still change details; the contract is updated first.

## D15 — The owner approves a gate by replying in chat (11 Dec 2026)

Answers PRD Q5. A command that ends at a gate sets its step to `awaiting-approval` and tells the owner what to approve and where the evidence is. The owner approves by replying in the chat (e.g. "approve G1"). Claude then records it with `node scripts/state.mjs approve <gate>`, which marks the step `done` and stores the approval date. A reply that asks for changes is not an approval: the step stays open. `/astro-conversion:status` also reminds the owner of an open gate and records an approval given in reply to it. The sidebar never approves.

## D14 — The distro lives in its own repo, MetaXemdash (11 Dec 2026)

Answers PRD Q2. The MetaHotels EmDash distro (D9, D10) is its own versioned repository, `MetaXemdash` (local working copy `C:\WorkingTree\MetaXemdash`; no remote yet). `setup` installs it at a pinned version and records `distroVersion` in the state file. The plugin never builds the content model itself.

## D13 — v1 targets MetaHotels sites on EmDash only (11 Dec 2026)

Answers PRD Q1. v1 converts MetaHotels WordPress/Elementor sites to Astro + EmDash on Dokploy. Other targets (plain EmDash, static Astro, non-WordPress sources) come later as separate `setup` profiles.

## D12 — A status sidebar (mod), always visible (11 Dec 2026)

A Claude Code **mod** shows a sidebar beside the chat **at all times** in a converted project (opens at session start, stays open; not opt-in) with the project's progress: every command (D7) with its state (done / waiting for your approval / next / not started / skipped by `scope`), the open gate and what the owner must do, and the next command to run. It updates as commands finish.

Source of truth: each command writes its result to a state file in the project (proposed `.astro-conversion/state.json`: command, status, gate, timestamps, one-line summary, evidence path). The sidebar only reads it; `/astro-conversion:status` prints the same thing in the chat where mods cannot run. Spec: PRD §8.

Constraint: mods run in Claude Code (terminal) and the Code tab of the Claude Desktop app, not in a regular Claude chat. Build and test it there.

## D11 — Read WordPress through its MCP endpoint, read-only (11 Dec 2026)

The site's WordPress MCP endpoint (`/wp-json/mcp/...`) is the main source for content and settings, replacing the manual WXR export and most owner inputs: every published post of every public type (incl. the metahotels-core types and their fields), taxonomies, SEO plugin fields, redirect plugin rules, menus, media library, site settings, Elementor forms, Elementor Custom Code (with display conditions — likely where Mirai and 123compare are embedded), and Polylang languages where used.

Rules: **read-only tools only**, one call at a time with a delay; credentials come from the Claude/MCP config and are never printed or written; secrets the site stores (Brevo, reCAPTCHA, ipapi keys) are **not** read through MCP — the owner enters them in the new site.

Still needed from outside the MCP: the rendered live pages (exact titles/descriptions as served, screenshots, motion), Search Console data, DNS/mail/TLS facts, the Dokploy server, and `wp-content/uploads` only if media URLs are not publicly reachable. WXR stays a fallback when a site has no MCP endpoint.

Reuse: the previous plugin version's `capture-site/scripts/wp-mcp.mjs` + `lib/wp-mcp-client.mjs` (in git history, commit `b617aca`) already implement this read-only reader.

## D10 — Third-party integrations are first-class, not "embeds" (11 Dec 2026)

Hotel sites depend on three third-party integrations that must work on day one:

1. **Popups with Brevo sign-up** (today: Elementor popups + the `[brevo_form]` shortcode from metahotels-core).
2. **Mirai booking engine** (code embedded per site, not in metahotels-core).
3. **123compare** rate comparison (code embedded per site, not in metahotels-core).

They are built into the MetaHotels distro (D9) as configurable features, with their own settings, CSP entries and verification checks. Details and open questions: [`metahotels-core-mapping.md`](metahotels-core-mapping.md) §5–§7.

**Status:** direction agreed; Mirai and 123compare details still needed from the owner.

## D9 — Own EmDash distro for MetaHotels sites (11 Dec 2026)

Every hotel site uses the same content types (from the **metahotels-core** WordPress plugin). Instead of building the content model per site, we maintain **one EmDash distro** with:

- the metahotels-core post types, taxonomies and fields **preloaded** (mirrored 1:1 so the WordPress import maps without guessing),
- the EmDash **Forms** plugin installed and required,
- the hotel integrations from D10.

The plugin installs the distro; it does not invent a content model per site. Mapping: [`metahotels-core-mapping.md`](metahotels-core-mapping.md).

Replaces the previous plugin's `emdash-hotel.mjs` model, which did not match metahotels-core (it merged restaurants and meetings into facilities, had no hotels, destinations or careers, and used field names that do not exist in the plugin).

## D8 — Ask "do you need this feature?" for every optional feature (11 Dec 2026)

Early in the process (preflight, before any build), the plugin asks the owner a yes/no question for **each optional feature**, not only comments: comments, search, popups / Brevo sign-up, forms, RSS, analytics + consent, booking engine (Mirai), rate comparison (123compare), and each metahotels-core content type the site actually uses. Each answer gets a one-line cost/benefit so the owner can decide quickly.

Anything answered "no" is not built, not migrated and not tested; its old URLs are still handled by the redirect rules. Answers are recorded in the project's decision log so they can be revisited.

## D7 — Break the process into commands; nothing runs in one go (11 Dec 2026)

The plugin is a set of commands, one per phase (or smaller), each ending at a gate the owner approves. No command runs the next one by itself. The runbook's length problem is solved by the commands, not by a separate checklist.

## D6 — Time estimates stay as they are (11 Dec 2026)

The runbook's 8–11 day estimate is accepted as-is.

## D5 — PostgreSQL, not SQLite (11 Dec 2026)

Database: **PostgreSQL** (Dokploy database service), not SQLite on a volume.

- Removes the shared-SQLite-file risk: deploys can use `start-first` (zero downtime) and more than one app container is possible.
- Backups become standard Postgres dumps instead of a custom `sqlite3 .backup` job.
- **Cost:** EmDash's built-in search needs FTS5 (SQLite only), so search endpoints return an error on Postgres. We build a **small custom search** using Postgres full-text search over the public collections.
- Constraints: the database role must own EmDash's tables (not a superuser) and must never be renamed; install `pg`.
- Runbook changes: spike S7 = prove custom search; S10 = prove Postgres backup and restore; Sections 6.6, 11.1, 11.7 and pitfalls 25/29 are superseded.

## D4 — CDN in front stays optional (11 Dec 2026)

Accepted trade-off: Cloudflare in front of Dokploy remains optional (runbook §13.6), not the default.

## D3 — Migrated content stored as cleaned HTML (11 Dec 2026)

Agreed: migrated body content goes into a trusted, sanitised HTML block by default; Portable Text is used for new content. Spike S3 gets a word-for-word fidelity gate.

## D2 — Redirects stay in EmDash (11 Dec 2026)

Accepted trade-off: per-URL redirects live in EmDash's Redirects (database), as the runbook says.

## D1 — Use EmDash + Dokploy even though it costs more to run than static (11 Dec 2026)

Accepted trade-off: an SSR app, a database and a server to maintain, in exchange for an editor-friendly admin for hotel teams.
