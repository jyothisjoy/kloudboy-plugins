---
description: Step 8 — move every published item, its fields, terms, media, exact SEO fields and (if scoped) comments into EmDash as cleaned HTML, proven by the migration gates; stops for the owner's content review
---
You run **step 8, migrate**, of an astro-conversion project (runbook §7, distro contract §4). Do this phase only, then stop at its gate. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`; `S` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run in the project root.

Rules (runbook §7):
- published items only;
- **body text is never rewritten**; spelling fixes are only those approved in `docs/content-rules.md`;
- titles and descriptions come from the live pages;
- no personal data leaves `migration/raw/`;
- back up before every import.

## 0. Can it run?

Run `STATE require migrate`. On exit 2, show its message and stop. Then run `STATE start migrate`.

## 1. Read fields and terms (you, WordPress MCP, read-only)

For every kept content URL of an enabled type in `docs/url-inventory.csv`, read the item with the site's WordPress MCP:
- `list-posts` with the post type and, on a multilingual site, the `language`, then `get-post` for each item;
- one call at a time;
- **only** these read tools and the preflight allowlist. Never call a tool whose name contains create, update, delete, set, replace, upload, insert, sync, link, purge, regenerate, restore or reply.

Write `migration/raw/wp/<lang>/<slug>.json` (`<lang>` is the item's language code, the default language too) with `{ "title", "date", "excerpt", "terms": {<taxonomy>: [slugs]}, "meta": {<metahotels-core meta keys>} }`. Record `_selected_hotel` as the **slug** of that hotel (look the ID up with `get-post`), not its ID: the distro links references by slug (distro contract §4). Never write author emails, user data or unrelated meta. Append each tool name called to `docs/preflight/mcp-calls.log`.

**Comments**: only if `scope.comments` is yes. Read approved comments with `list-comments` and write `migration/raw/comments.json` (gitignored). Each comment keeps only post slug, parent, author display name, date and text. Never record email, IP, website or user agent. Skip pingbacks and trackbacks. Anonymise names that contain an email address.

## 2. Extract and download (delegate to `bulk-worker`)

Brief `bulk-worker` with the absolute project path. It runs, in order:
1. `node "S/migrate-extract.mjs"` — exit 0;
2. `node "S/migrate-media.mjs"`.

It reports their JSON output unchanged.

## 3. Load and verify (delegate to `builder`)

Brief `builder`. It does the following:
1. Apply the approved spelling list from `docs/content-rules.md` to the payloads' text, exact matches only. It lists each change made in `docs/spelling-applied.csv`.
2. Back up and import: `pg_dump` to `migration/backups/migrate-<date>.sql`, then `npm run distro:import -- migration/out --backup-taken`. Comments, if scoped, go in with the importer's comments option. The import must report 0 failures and every media URL mapped (media already broken on the live site excepted). Check `ignoredFields`: a metahotels-core field listed there means the payload key is misspelt.
3. Rebuild and start the site. Run `node "S/migrate-verify.mjs" --base http://localhost:4321`.
4. Fix what the gates find:
   - extraction bugs go into the converter run (re-extract, re-import after a new backup);
   - never fix a gate by editing the expected values.
5. Load staging, once the local gates pass:
   - The owner creates an import token in the staging admin (scopes in distro contract §3) and pastes it into the local `.env` as `IMPORT_TOKEN` themselves; never ask for it in chat.
   - Back up staging (Dokploy database backup).
   - Run `npm run distro:push -- https://<staging> migration/out`. It reports items already on staging as `updated`; that is expected.
   - Run `node "S/migrate-verify.mjs" --base https://<staging>`.
6. Write the **strict one-off check** the runbook asks for: compare every post's text character by character, ignoring whitespace, and save it as `scripts/strict-compare.mjs` in the project.

## 4. Verify (you)

Re-run `node "S/migrate-verify.mjs" --base https://<staging>` yourself. **Done when**:
- every gate reports 0 failures on staging (exists, title, description, words, alt, leftovers, emails, broken links);
- `docs/image-map.csv` has no unexplained broken media (media already broken on the live site is listed, not fixed);
- the strict compare passes;
- a scan of the repo (`git grep` for `@` addresses and IPs outside `migration/raw/`) finds no commenter data.

Then write `docs/unfaithful-items.md` from `migration/extract-report.json` and the media report. List each item **by URL**: what did not convert faithfully, and what you did instead.

## 5. Stop at the content-review gate

Run `STATE gate migrate --ask "Review docs/unfaithful-items.md and the spelling changes; approve the migrated content" --evidence docs/unfaithful-items.md --summary "<n> items, <n> media, words <found>/<live>, 0 gate failures"`.

Give the owner:
- the numbers from `docs/migration-report.json`;
- the unfaithful-items list;
- the spelling changes applied;
- the images whose alt text is generic, for them to improve.

Then say: "Reply **approve content-review** to approve, or tell me what to change." On approval, run `STATE approve content-review --note "<their words>"`. The next command is `/astro-conversion:build home`; name it, don't run it.
