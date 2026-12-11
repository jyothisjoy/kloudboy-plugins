# astro-conversion — PRD

As of 11 Dec 2026 · Owner: Jyothis Joy · Plugin: `astro-conversion` in the `kloudboy` marketplace

> Coding agents read this file. Decisions made after it live in [`decisions.md`](decisions.md) and override it.
> The process it automates is [`runbook.md`](runbook.md); the hotel content model is [`metahotels-core-mapping.md`](metahotels-core-mapping.md).

---

## 1. Overview

`astro-conversion` is a Claude Code plugin that moves a hotel's WordPress/Elementor website to **Astro + EmDash**, deployed on **Dokploy** with **PostgreSQL**, without losing search rankings or the site's look and feel.

It turns the 1,600-line runbook into **one command per phase**. Each command does its phase, records the result, and **stops at a gate** the owner approves. A **sidebar is always visible** beside the chat showing where the project is and what runs next.

**Problem.** A migration done by hand (or by an agent in one long session) is hard to follow, easy to get wrong on SEO, and impossible to resume or audit. The reference project (jyothisjoy.com) proved the process; it was not repeatable.

**Vision.** For every MetaHotels site: install the plugin, run the commands in order, approve at each gate, and launch a site that keeps every URL, title and design detail, on a shared, proven MetaHotels EmDash distro.

## 2. Goals and non-goals

**Goals**

1. **Rankings preserved:** every old URL answers 200 or one 301 to a 200; titles, descriptions, canonicals, Open Graph and structured data match the old site, except approved, documented differences.
2. **Same look and feel:** visual and motion parity at 1440 / 834 / 390 px; only accessibility, performance, responsive and consistency fixes without approval.
3. **Step by step:** nothing runs in one go (D7). Every command ends at a gate; no command starts the next one.
4. **Always visible progress:** a sidebar shows every step's state at all times (D12).
5. **One distro for all hotels:** the metahotels-core content model, Forms plugin and hotel integrations come preloaded (D9, D10).
6. **Only what the hotel needs:** every optional feature is a yes/no question before any build (D8).
7. **Verified, not claimed:** every gate is a script or a visible artefact; sub-agent reports are re-checked.

**Non-goals (v1)**

- Static (non-EmDash) output, or non-WordPress sources. **[Open question Q1]**
- Running DNS changes, entering secrets or publishing on the owner's behalf.
- Writing to the live WordPress site (read-only MCP only, D11).
- Rewriting the owner's content (spelling fixes only, from an approved list).

## 3. Users

| User | Needs |
|---|---|
| **Developer at Kloudboy** (runs the plugin in Claude Code) | Clear next step, resumable progress, verified checks, no surprises |
| **Owner / approver** (Jyothis, or the hotel's contact) | Short, visual gates: side-by-side pages, one-page rule tables, plain-language questions |
| **Hotel editor** (after launch) | An EmDash admin with the hotel's familiar content types, forms and popups |

## 4. Principles (non-negotiable)

Carried from the runbook (§0.3):

1. Search ranking preservation is requirement #1.
2. The look stays the same unless the owner approves a change.
3. The owner's content stays the owner's.
4. Nothing irreversible happens without the owner: DNS, keys/secrets, credentials, publishing, deleting.
5. Never trust a green check you did not re-run.
6. **Rebuild, don't copy:** every template and component is written fresh in Astro (plain CSS + small vanilla JS), using the live site only as the reference (screenshots, measured styles, motion inventory). No WordPress, Elementor or theme CSS/JS is imported. Reused as-is: the owner's assets (images, logos, SVGs, fonts, self-hosted) and third-party vendor scripts that must run unchanged (Mirai, 123compare, reCAPTCHA).
7. **No AI attribution anywhere** — not in this plugin's repo, and not in any project it works on (see §11).

## 5. What the plugin contains

```
plugins/astro-conversion/
├── .claude-plugin/plugin.json
├── commands/            # one file per command in §6
├── agents/              # architect, builder, bulk-worker, reviewer (runbook §2.2)
├── skills/              # capture, inventory, design-reference, migrate, verify, dokploy …
├── scripts/             # Node checks: check-urls, check-metadata, migration verify, wp-mcp reader
├── mod/                 # the status sidebar (§8)
├── templates/           # CLAUDE.md, PRD, plan, settings.json written into each project
└── docs/                # this folder
```

**Agents** (model routing from the runbook): `architect` (Opus: schemas, URL rules, design briefs, security design), `builder` (Sonnet: building), `bulk-worker` (Haiku: crawls, metadata, running checks), `reviewer` (Opus, read-only: gates and the launch review; never the agent that built the work).

**Distro:** the MetaHotels EmDash distro is installed by `setup` at a pinned version. Location **[Open question Q2]**; proven once by the distro's own spike (runbook §6.0), not per hotel.

## 6. Commands

Namespace: `/astro-conversion:<command>`. Every command:

- reads the project's state (§7) and **refuses to run** if an earlier required command is not `done` (it names the command to run instead);
- does its work, delegating to the agent in the table;
- runs its **Done-when** check itself;
- writes its result to the state file and **stops**, telling the owner what to approve;
- never starts another command.

| # | Command | Does | Agent | Done when | Gate |
|---|---|---|---|---|---|
| 0 | `status` | Prints the state of every step and the next command (same data as the sidebar). Runs any time. | — | — | — |
| 1 | `preflight` | Connects to the WordPress MCP (read-only) and records what the site runs; checks DNS, mail (MX/SPF), TLS for apex and `www`, Search Console verification method; requests the remaining owner inputs (GSC export, Dokploy server, S3 destination, CMS users); bootstraps the project repo (CLAUDE.md, PRD, plan, agents, `.claude/settings.json`, state file). | builder | Inputs tracked; DNS/mail/TLS facts recorded; repo bootstrapped | Owner confirms inputs |
| 2 | `scope` | Asks "do you need this?" for every optional feature (comments, search, popups/Brevo, forms, RSS, analytics + consent, Mirai, 123compare), every metahotels-core content type and every language the site serves (D17), each with a one-line cost/benefit. "No" items are skipped in every later command. | architect | Every item answered | **Owner answers** |
| 3 | `inventory` | Builds `docs/url-inventory.csv` from sitemaps, crawl, WordPress MCP and probes; captures exact SEO metadata from live pages (`docs/seo-metadata.json`); probes WordPress's own redirects (`docs/extra-redirects.csv`). | builder + bulk-worker | Completeness script: 0 missing sitemap URLs, no duplicates, no PII | — |
| 4 | `url-decisions` | Decides keep / 301 for every URL as a one-page rule table (`docs/url-decisions.md`). | architect | Every row has an action; no chains, loops or 301s to non-200 | **G1** |
| 5 | `design-reference` | Screenshots (1440/834/390), computed styles, Elementor kit values, assets, **motion inventory** measured in a real browser; builds a side-by-side review page. | builder → architect | Reference doc + screenshots + side-by-side page exist | **G2** "matches" |
| 6 | `brief` | `PRODUCT.md`, content rules (spelling list), layout plan per template group. | architect | Each doc has its Done-when and ≤3 questions with recommendations | **G3–G5** |
| 7 | `setup` | Installs the MetaHotels distro (pinned), local + staging PostgreSQL, Dockerfile, env template; enables only the `scope` = yes content types and features. | builder | One entry of each enabled type renders at its old URL with its exact old title | — |
| 8 | `migrate` | Imports content, taxonomies, fields, media, SEO fields and (if yes) comments from the WordPress MCP; content stored as cleaned HTML (D3). | builder + bulk-worker | Migration gates (runbook §7.8) pass; spelling list delivered | Owner reviews unfaithful-items list |
| 9 | `build <group>` | Templates, one group per run: `home` (header, footer, home) → `content` → `pages`. | builder | Build 0 errors/warnings; screenshots vs reference; no overflow; axe 0 serious | **G6** per group |
| 10 | `integrate <feature>` | One feature per run, only if `scope` = yes: `forms`, `popups` (Brevo), `mirai`, `123compare`, `search`, `analytics`, `rss`, `comments`. | builder (+ architect for security design) | Feature's checklist passes on staging (e.g. comments 13-point list, runbook §9.2) | Owner tests on staging (**G7** for keys) |
| 11 | `harden` | Loads redirects into EmDash; keeps old image URLs; security headers + CSP; SEO parity. | builder | `verify:urls` 0 failures, `verify:seo` 0 unexplained, CSP 0 violations, on staging | — |
| 12 | `deploy` | Dokploy production app + PostgreSQL service, domains, health check, rollback, scheduled backups and **one restore test**. | builder | Health check passes; bad deploy rolls back; restore tested | **G7** owner enters secrets |
| 13 | `review` | Independent, read-only launch review against PRD acceptance criteria; hunts for missed URLs. | reviewer | Verdict written | Verdict **ready** |
| 14 | `launch` | Cutover checklist; owner switches DNS; turns EmDash "Go live" on; verifies production. | builder | `verify:urls` + `verify:seo` 0 on production; admin protected on the production host | **G8** owner approves the switch |
| 15 | `after-launch` | Day-1, week-1, month-1 checks (404 log, Search Console, backups, CWV). Repeatable. | bulk-worker | Each check recorded | — |

Commands 9 and 10 take an argument and appear in the sidebar as one row per group/feature.

## 7. State file

Each project keeps its progress in **`.astro-conversion/state.json`** (committed). Commands write it; the sidebar and `status` read it. Nothing else is a source of truth for progress.

```json
{
  "schemaVersion": 1,
  "plugin": "astro-conversion",
  "pluginVersion": "1.0.0",
  "site": { "origin": "https://example-hotel.com", "repo": "owner/repo" },
  "distroVersion": "x.y.z",
  "scope": { "comments": false, "search": true, "popups": true, "mirai": true, "123compare": true,
             "contentTypes": { "hotels": false, "rooms": true, "offers": true },
             "languages": { "en": true, "ar": true, "de": false }, "defaultLanguage": "en" },
  "steps": [
    {
      "id": "inventory",
      "status": "done",
      "gate": null,
      "startedAt": "2026-12-11T10:00:00+05:30",
      "finishedAt": "2026-12-11T11:20:00+05:30",
      "summary": "330 URLs; 0 missing from sitemaps",
      "evidence": "docs/url-inventory.csv"
    },
    {
      "id": "url-decisions",
      "status": "awaiting-approval",
      "gate": { "id": "G1", "ask": "Approve the URL rules in docs/url-decisions.md" }
    },
    { "id": "build:home", "status": "not-started" },
    { "id": "integrate:comments", "status": "skipped", "summary": "scope: not needed" }
  ]
}
```

- `status` is one of: `not-started`, `running`, `awaiting-approval`, `done`, `failed`, `skipped`.
- A gate is approved by the owner in the chat; the command that owns the gate (or `status --approve <gate>`) records the approval with the date. **[VERIFY]** exact approval mechanism during build.
- No secrets, personal data, URLs with tokens or file contents in the state file.

## 8. Status sidebar (mod) — always visible

A Claude Code **mod** shows a sidebar beside the chat **at all times** while working in a project that has `.astro-conversion/state.json`.

**Must:**

1. **Always shown:** opens automatically when the session starts in a converted project and stays open; no command or setting is needed to see it. In a folder without a state file it shows a single line: "Not an astro-conversion project — run `/astro-conversion:preflight`."
2. List **every step** in order (with `build` groups and `integrate` features as separate rows), each with its state in words and an icon: Done · Waiting for your approval · Running · Next · Not started · Skipped · Failed.
3. Show at the top: the **next command to run** (copyable) and, if a gate is open, **what the owner must approve** with a link to the evidence file.
4. Show per step: one-line summary and finish date when done; the reason when skipped or failed.
5. **Update live** when the state file changes (no restart).
6. Read-only: the sidebar never runs commands, approves gates or edits files.
7. Status is always in words, never colour alone (accessibility).

**Constraint:** mods run in Claude Code (terminal) and the Code tab of the Claude Desktop app, not in a regular Claude chat. `/astro-conversion:status` prints the same information wherever the mod cannot run.

## 9. Sources of truth for the old site

- **WordPress MCP, read-only (D11):** posts of every public type with metahotels-core fields, taxonomies, SEO plugin fields, redirect rules, menus, media library, settings, Elementor forms, Elementor Custom Code (with display conditions), Polylang languages. One call at a time, delay between calls; credentials from the MCP config, never printed or written.
- **Live rendered pages:** exact titles/descriptions as served, screenshots, motion, word-level content fidelity.
- **Owner:** Search Console export, DNS/registrar access, Dokploy server, S3 destination, secrets (entered by the owner only).
- **Fallback:** WXR export when a site has no MCP endpoint.

## 10. The MetaHotels distro (summary)

Full spec: [`metahotels-core-mapping.md`](metahotels-core-mapping.md).

- **Content model:** the 9 metahotels-core post types and 11 taxonomies, same URL slugs, fields from the plugin's meta keys; posts and pages; per-site enable/disable.
- **Required plugin:** EmDash Forms.
- **Hotel integrations (D10):** popups + Brevo sign-up (email + WhatsApp + country code, reCAPTCHA, ipapi, Brevo lists), Mirai booking engine, 123compare — each a setting + component, CSP-listed, loaded only where used. Mirai/123compare embed details come from the MCP's Custom Code read **[VERIFY]**.
- **Languages (D17):** every kept language at its old URLs, translations linked, `<html lang dir>`, hreflang, per-language menus and sitemap, a language switcher, RTL layout.
- **Platform:** Astro (Node standalone) + EmDash + **PostgreSQL** (D5) + custom Postgres full-text search; Docker on Dokploy; versioned schema migrations for all hotel databases.

## 11. Rules the plugin enforces in every project

1. **No AI attribution in Git:** `preflight` writes `.claude/settings.json` with `{"attribution": {"commit": "", "pr": "", "sessionUrl": false}}` and a CLAUDE.md rule; agents never add `Co-Authored-By`, "Generated with" or session lines to commits, PRs or code comments; `review` fails if any commit in the project carries one.
2. Commit only when the owner asks; never force-push `main`.
3. No secrets or commenter PII in Git, reports, state file or chat; scans run before `review` and `launch`.
4. Read-only access to the live WordPress site.
5. Kill only processes the plugin started.

## 12. Acceptance criteria (for the plugin, v1)

1. Every command in §6 exists, refuses to run out of order, writes the state file and stops at its gate.
2. The sidebar is visible from session start in a converted project, lists every step with its state in words, shows the next command and open gate, and updates within seconds of a state change.
3. A full run on one pilot hotel site reaches `launch` with `verify:urls` and `verify:seo` at 0 on production, the independent review **ready**, and the owner's sign-off on every gate.
4. `scope` = no items are absent from the built site and marked `skipped` in the sidebar.
5. No commit in the plugin repo or the pilot project carries AI attribution.
6. The WordPress MCP is only ever called with read-only tools (checked from the call log).

## 13. Open questions

| # | Question | Recommendation |
|---|---|---|
| Q1 | Is the plugin for MetaHotels sites only, or also for other WordPress sites (plain EmDash, or static Astro like the reference project)? | v1 = MetaHotels on EmDash only; add other targets later as separate `setup` profiles |
| Q2 | Where does the distro live? | Its own repo (e.g. `metahotels-emdash`), versioned, installed by `setup` at a pinned version |
| Q3 | Mirai and 123compare embed details | Read from the pilot site's Elementor Custom Code via MCP, then confirm with the owner |
| Q4 | Brevo popup bot check: keep reCAPTCHA v3, or switch to Turnstile/hCaptcha? | Keep reCAPTCHA v3 for v1 (existing keys, Brevo flow unchanged) |
| Q5 | How the owner approves a gate (chat reply vs `status --approve`) | Decide during build of `status`; record in decisions.md |
