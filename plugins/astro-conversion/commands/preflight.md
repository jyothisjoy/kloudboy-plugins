---
description: Step 1 — bootstrap the project, read the live WordPress site (read-only) and its domain, and request the owner's inputs; stops at the inputs gate
argument-hint: <live site origin, e.g. https://hotel.example>
---
You run **step 1, preflight**, of an astro-conversion project (WordPress/Elementor → Astro + EmDash on Dokploy). Do this phase only, then stop at its gate. Never start another `/astro-conversion:*` command.

`STATE` below means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`, run in the project root.

## 0. Can it run?

- If `.astro-conversion/state.json` exists, run `STATE status`. If preflight is `done` or waiting for approval, show that and ask whether to run it again before doing anything. Otherwise go on.
- The live site's origin is `$ARGUMENTS`. If it is empty or not an `https://` origin, ask for it and stop.
- Find this site's WordPress MCP server: a connected MCP server whose tools are named `mcp-adapter-*` and whose `get-site-settings` answers this origin. If several could match, ask the owner which one. If none is connected, say so: preflight goes on without it and inputs.md marks the WordPress facts as "WXR export needed" (the fallback in PRD §9).

## 1. Bootstrap (delegate to the `builder` agent)

Give `builder` a brief with the absolute project path. The brief says that `{{SITE}}` is the host without `www.`, `{{ORIGIN}}` is the origin and `{{DATE}}` is today, and that it must:

- copy these templates from `${CLAUDE_PLUGIN_ROOT}/templates/`, filling in `{{SITE}}`, `{{ORIGIN}}` and `{{DATE}}`. It never overwrites an existing file. It reports each file it skipped and why.
  - `CLAUDE.md` → `CLAUDE.md`. If the project already has one, it appends the template's "Git (strict)" and "Rules" sections only when they are missing.
  - `settings.json` → `.claude/settings.json`. If that file exists, it merges the `attribution` keys in, and the result must still parse.
  - `gitignore` → `.gitignore`. If that file exists, it appends the missing lines.
  - `PRD.md` → `docs/PRD.md` and `inputs.md` → `docs/inputs.md`. It leaves the `{{SUMMARY}}`, `{{BACKGROUND}}`, `{{WP_FACTS}}` and `{{DOMAIN_FACTS}}` placeholders in place for step 4.
- run `git init -b main` only if the folder is not a git repository. It never commits.
- run `node "${CLAUDE_PLUGIN_ROOT}/scripts/domain-facts.mjs" <host>` and save the output to `docs/preflight/domain-facts.json`.
- report its checks: `.claude/settings.json` parses and has `"commit": ""`, `"pr": ""` and `"sessionUrl": false`; the domain-facts JSON parses.

Re-run those two checks yourself. Then run `STATE init --origin <origin>`, unless the state file exists, and `STATE start preflight`.

## 2. Read the WordPress site (you, not a sub-agent; read-only)

Call only these tools of the site's MCP server, one call at a time, and wait about a second between calls:
`get-site-settings`, `site-health`, `content-integrations-status`, `list-post-types`, `list-posts` (to count each public type), `list-terms`, `list-menus`, `list-menu-locations`, `seo-get-settings`, `redirects-list`, `polylang-list-languages`, `elementor-list-templates`, `elementor-list-custom-code`, `elementor-get-conditions`, `litespeed-get-settings`, `list-comments` (count only).

Never call any other tool of that server. Never call a tool whose name contains `create`, `update`, `delete`, `set`, `replace`, `upload`, `insert`, `sync`, `link`, `purge`, `regenerate`, `restore`, `reply` or `translation`. If a tool on the list is missing, note it and go on. Append each tool name you call to `docs/preflight/mcp-calls.log`, one per line, with no arguments and no results.

Write `docs/preflight/wordpress.md` with these facts:

- WordPress, Elementor, SEO-plugin and redirect-plugin versions.
- Each public post type with its published count. Mark the metahotels-core types.
- Taxonomies with their term counts, and the menus with their locations.
- Languages, if Polylang is active: each code, which is the default, which are right-to-left, and the published count per language.
- How many redirect rules exist.
- Elementor templates by type, popups included.
- Custom Code snippets by name, location and display condition. **Do not copy their code**: they may hold keys. Say which ones look like Mirai, 123compare, analytics or reCAPTCHA.
- How many comments there are, approved and pending.

Leave out personal data, credentials and site secrets.

## 3. Check what you were given

- Open `docs/preflight/domain-facts.json`. Note the A record (the rollback IP), the MX provider, the SPF record and TLS validity for both apex and `www`. Note whether Search Console is verified by a DNS TXT record (it survives the move) or by a meta tag (it must be carried over).
- Note where `www` points: a CNAME to a CDN (QUIC.cloud, Cloudflare, …) must be re-pointed at launch together with the apex.
- Flag anything risky: an invalid `www` certificate, mail on the apex, a missing MX (ask whether the domain receives mail), `www` behind a CDN, more than one language (D17: `scope` asks which to keep), or a home page that is not 200.

## 4. Fill in the inputs and the background

In `docs/inputs.md`, replace `{{WP_FACTS}}` with a short summary of `wordpress.md` and `{{DOMAIN_FACTS}}` with the facts and flags from step 3. In `docs/PRD.md`, replace `{{BACKGROUND}}` with the same facts and `{{SUMMARY}}` with one paragraph. Mark each input Received or Missing from what the owner has already given in this chat. Never ask for or write a secret.

## 5. Stop at the gate

Run:
`STATE gate preflight --ask "Confirm the owner inputs and the site facts in docs/inputs.md" --evidence docs/inputs.md --summary "<n> of 8 inputs received; <one risk or 'no risks found'>"`

Then tell the owner, in plain language:
- what you found, the risks first;
- which inputs are still missing and why each matters;
- "Reply **approve inputs** to confirm, or tell me what to change." Missing inputs do not block approval, but each one blocks the step named beside it.

When the owner approves in reply, run `STATE approve inputs --note "<their words, one line>"` and show `STATE status`. The next command is `/astro-conversion:scope`; name it, don't run it.
