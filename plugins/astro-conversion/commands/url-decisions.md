---
description: Step 4 — decide keep or 301 for every old URL as a one-page rule table; checked for chains, loops and targets that won't answer 200; stops at gate G1
---
You run **step 4, url-decisions**, of an astro-conversion project (runbook §4.5). Do this phase only, then stop at its gate. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`, `RULES` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/url-rules.mjs"`. Run in the project root.

## 0. Can it run?

Run `STATE require url-decisions`. On exit 2, show its message and stop. Then run `STATE start url-decisions`. If this is a re-run after the owner asked for changes, start from the existing `docs/url-rules.json` and their requested changes.

## 1. Draft the rules (delegate to `architect`)

Brief `architect` with the absolute project path. It reads:
- `docs/url-inventory.csv` and `docs/extra-redirects.csv`;
- `docs/inventory/summary.json`, `docs/scope.md`, and `docs/inventory/gsc-pages.csv` if present;
- the "Decide each URL's fate" section of `${CLAUDE_PLUGIN_ROOT}/docs/runbook.md` (§4.5).

It writes two files.

**`docs/url-rules.json`** holds ordered rules (the format is in the header of `${CLAUDE_PLUGIN_ROOT}/scripts/url-rules.mjs`). The defaults that worked:
- keep home, pages, posts and every in-scope content type at the same URL;
- keep the indexable taxonomy archives that are in the sitemap and linked (they must be built);
- 301 pagination to its first page;
- 301 date and author archives to what live did (`mirror`);
- 301 feeds to the new `/rss.xml` if `rss` is in scope, otherwise to the page they belong to;
- 301 old sitemaps to the new sitemap index;
- mirror every WordPress variant in `extra-redirects.csv`;
- give content types scoped "no" a 301 to the nearest kept page;
- keep every URL of every kept language (D17); give each language scoped "no" a 301 to the same page in the default language, e.g. `{ "match": { "path": "^/de/(.*)$" }, "action": "301", "target": "/$1" }` when the slugs are the same across languages (check a few rows; list the rows whose default-language page does not exist);
- `?p=` IDs serve the home page (document it).

Avoid 410: the acceptance criterion is "200 or one 301 to a 200". List every path the new site adds under `newUrls`.

**`docs/url-decisions.md`** is one page for the owner. It has:
- the rules table, one line per rule with its row count;
- the **pages that must be built** (kept archives, `newUrls`);
- the decisions marked **provisional** and which rows would change with Search Console data;
- constraints for loading the redirects later;
- at most three open questions, each with a recommendation.

`architect` runs `RULES` until it exits 0 and puts the per-rule counts from its output into the table.

## 2. Verify (you)

Re-run `RULES --check`. **Done when** it exits 0:
- every inventory row and every WordPress variant has an action;
- every 301 ends at a kept URL or a `newUrls` path;
- there are no chains and no loops.

Spot-check five rows of `docs/redirects.csv` against the live site's behaviour in `extra-redirects.csv`.

## 3. Stop at gate G1

Run `STATE gate url-decisions --ask "Approve the URL rules in docs/url-decisions.md" --evidence docs/url-decisions.md --summary "<keep> kept, <redirects> redirects, 0 chains"`.

Show the owner the rules table and the open questions, not the CSV. Then say: "Reply **approve G1** to approve, or tell me what to change." On approval, run `STATE approve G1 --note "<their words>"`. If they ask for changes, re-run this command. The next command is `/astro-conversion:design-reference`; name it, don't run it.
