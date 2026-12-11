---
description: Step 15 — day-1, week-1 and month-1 checks after launch (404 log, Search Console, backups, Core Web Vitals); repeatable
argument-hint: day1 | week1 | month1
---
You run **step 15, after-launch $ARGUMENTS**, of an astro-conversion project (runbook §13.3). This step is repeatable; run it at each checkpoint. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`; `S` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run in the project root.

## 0. Can it run?

Run `STATE require after-launch`; on exit 2, show its message and stop. If `$ARGUMENTS` is empty, pick the next checkpoint not yet in `docs/after-launch.md`. Run `STATE start after-launch`.

## 1. Checks (delegate the fetching to `bulk-worker`, then read the results yourself)

Every checkpoint:
- `node "S/verify-urls.mjs" --base https://<domain>` exits 0;
- the EmDash **404 log**: every miss that existed on the old site gets a 301 in the admin, added to `docs/redirects.csv` in the same change; junk probes are ignored;
- the Dokploy logs show no 5xx bursts;
- the nightly backups ran (Dokploy backup list);
- disk usage is reasonable;
- staging is still `noindex`;
- production pages are not `noindex`.

Additional checks per checkpoint:

| Checkpoint | Checks |
|---|---|
| `day1` | `verify-seo` on production; robots.txt; `noindex` absent from three page sources; every form submission arrived (the owner confirms) |
| `week1` | Search Console: indexing (Pages) errors, the sitemap is read, and Performance compared with `gsc_clicks` in the inventory; the Core Web Vitals report |
| `month1` | Pages that lost traffic, each checked for a title or description mismatch or a missing redirect; the provisional decisions in `docs/url-decisions.md` reviewed with real traffic; Core Web Vitals; secrets exposed during the work rotated (the owner does it); after two clean weeks, the owner decides when to retire WordPress, keeping its final backup for a year |

Search Console data comes from the owner (an export or a screenshot), or from a connected Search Console tool if this session has one. Read-only.

## 2. Record and finish

Append a dated section to `docs/after-launch.md` with one line per check: pass or fail, the number, and any action taken. Then run `STATE finish after-launch --summary "<checkpoint>: <n> checks, <n> actions" --evidence docs/after-launch.md`.

Tell the owner the findings, what they must do, and when the next checkpoint is due. A later run reopens the step; that is expected.
