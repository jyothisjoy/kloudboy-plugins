---
description: Step 3 — build the URL inventory, the exact SEO baseline and WordPress's own redirects from the live site; done when the completeness check passes
---
You run **step 3, inventory**, of an astro-conversion project (runbook §4.1–4.4). Do this phase only, then stop. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"` and `SCRIPTS` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run everything in the project root.

## 0. Can it run?

Run `STATE require inventory`. On exit 2, show its message and stop. Then run `STATE start inventory`. The live origin is `site.origin` in `.astro-conversion/state.json`.

**Capture now, before anything on the live site changes.** This is the baseline the rebuild is tested against.

## 1. Read WordPress's published URLs (you; read-only MCP)

Use the same WordPress MCP server as preflight (named in `docs/preflight/wordpress.md`). Call only `list-post-types` and `list-posts`, one call at a time, about a second apart. Page through every public post type, published items only, and include every type, even those scoped "no": their URLs must still be handled.

Write `docs/inventory/wp-urls.csv` with the columns `url,type,comment_count`. `comment_count` is a number only. Never write commenters' names, emails or IPs. If the results expose old slugs (`_wp_old_slug`) of published items, write them to `docs/inventory/old-slugs.csv` as `old_path` rows.

Append each tool name you call to `docs/preflight/mcp-calls.log`. If the site has no MCP server, skip this part and say so in the summary.

If the owner provided a Search Console Pages export, save it as `docs/inventory/gsc-pages.csv`.

## 2. Crawl and probe (delegate to `bulk-worker`)

Give `bulk-worker` the absolute project path and these commands to run in order. The `--wp`, `--gsc`, `--blog-prefix` and `--old-slugs` flags are passed only when their file or setting exists. The blog prefix comes from `wordpress.md`.

1. `node "SCRIPTS/inventory.mjs" --origin <origin> --wp docs/inventory/wp-urls.csv --gsc docs/inventory/gsc-pages.csv`
2. `node "SCRIPTS/redirect-probe.mjs" --blog-prefix <prefix> --old-slugs docs/inventory/old-slugs.csv`
3. `node "SCRIPTS/inventory-check.mjs"`

They are slow on purpose: one request at a time, half a second apart. Ask for the exit codes and the printed JSON.

## 3. Verify (you)

Re-run `node "SCRIPTS/inventory-check.mjs"` yourself. **Done when** it exits 0:
- every sitemap URL is in the inventory, with no duplicates and the exact columns;
- the inventory files hold no emails or IPv4 addresses;
- every 200 page has a title;
- 5 random pages re-fetched still match.

If a check fails, fix the cause and re-run, but never edit the CSV by hand to pass. A summary with `overMax` above 0 means the crawl stopped early: re-run with a higher `--max`. If you have to stop before the check passes, record why with `STATE fail inventory --reason "<one line>"`.

From the check's `notes` and `docs/inventory/summary.json`, list for the owner: pages without a description, duplicate titles, odd statuses (404s and 5xx in the sitemap), and the counts by type. **Do not fix any of them**: they are the baseline.

## 4. Finish

Run `STATE finish inventory --summary "<urls> URLs, <images> images, <extra> extra redirects; 0 missing from sitemaps" --evidence docs/url-inventory.csv`.

Tell the owner what was captured and the list from step 3. The next command is `/astro-conversion:url-decisions`; name it, don't run it.
