---
description: Step 10 — wire one scoped feature (forms, popups, mirai, 123compare, search, analytics, rss, comments) into the new site, prove its checklist on staging, and stop for the owner to test it
argument-hint: forms | popups | mirai | 123compare | search | analytics | rss | comments
---
You run **step 10, integrate $ARGUMENTS**, of an astro-conversion project (runbook §9, mapping §5–7, D10). Do **one** feature, then stop at its gate. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`; `S` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run in the project root. The staging URL is in `docs/environments.md`.

## 0. Can it run?

`$ARGUMENTS` must be one of the eight features; otherwise say so and stop. Run `STATE require integrate:$ARGUMENTS`; on exit 2, show its message and stop. If the state file shows the step **skipped** (scope said no), say so and stop. Then run `STATE start integrate:$ARGUMENTS`.

## 1. Gather what the feature needs (you)

Read the relevant facts from `docs/preflight/wordpress.md`, `docs/inputs.md` and `docs/reference/motion-hints.json`.

For **mirai** and **123compare**:
- Where the embed lives: Elementor Custom Code and its display conditions. Read it with `elementor-list-custom-code` and `elementor-get-conditions` (read-only).
- What the owner must give, if it isn't there yet: hotel ID, locale, currency, deep-link codes per room or offer, the 123compare embed details, and whether they set cookies.

Ask the owner only for what is missing, in one message. **Keys and secrets are never typed in chat**: the owner enters them in the EmDash admin or in Dokploy (G7).

## 2. Build (delegate to `builder`; `architect` first for forms, popups and comments)

**Distro first (D18).** If the installed distro's README lists `$ARGUMENTS` as an integration, do not build it: switch it on, have the owner enter its settings in the EmDash admin, style it to the brief, and prove the same checklist. Otherwise build it in the project as below.

For **forms**, **popups** and **comments**, brief `architect` first. It writes the security design in `docs/integrations/$ARGUMENTS.md`: data kept, spam control, CSP entries and failure modes, following the checklist below. `builder` then builds to it.

Every feature follows these rules:
- It is **off when its settings are empty**: no script, no request and no CSP entry.
- Settings live in EmDash settings or Dokploy env, never in the repo.
- Third-party scripts load **on first use**, not on every page.
- The CSP lists only the feature's own domains.
- Nothing breaks without JavaScript.

| Feature | What to build | Checklist (all on staging) |
|---|---|---|
| `forms` | Rebuild each old Elementor form with the **EmDash Forms** plugin (D9): the same fields, labels, required marks and order as on the live site. Add a thank-you page (`noindex`), a honeypot, and a captcha loaded on first use whose challenge opens **inside** a popup when the form is in one. If the captcha does not load, show the owner's email and phone instead. | Every form submits with a test entry, and the owner receives it (G7). The form is disabled while its delivery setting is empty. Errors are announced (`aria-live`) and focus moves to the first error. Consent boxes start unticked. A blocked captcha shows the fallback. |
| `popups` | A **Popups** collection (content, form, trigger: delay, scroll % or exit intent; pages, frequency, devices), rendered as a native `<dialog>` that is fixed from the first frame. The Brevo sign-up (email + WhatsApp with country code) is a server route: reCAPTCHA v3 on use, the Brevo contact upserted to the chosen lists, and secrets on the server only. Honour the old popup cookie names. | The popup opens on its trigger, at the set frequency and only on its pages. Esc and the close button work and focus returns. There is no layout shift. A test contact reaches the right Brevo list (the owner checks). No secret appears in the page source. |
| `mirai` | Booking-engine settings (hotel ID, locale, currency), a booking bar component, and the booking code fields on rooms and offers. The Mirai script loads only where the live site shows it. | A search from the bar opens Mirai with the right hotel, dates and guests. Room and offer deep links open the right rate. CSP has 0 violations. Pages without the bar load no Mirai requests. |
| `123compare` | The embed as a component with its settings, placed where the live site shows it, getting the Mirai context if it needs it. | Prices appear on staging where they appear on live. CSP has 0 violations. Disabling the setting removes every request. |
| `search` | A small PostgreSQL search over the content collections, not pages or listings (EmDash's built-in search does not run on PostgreSQL, D5; the distro's `docs/spike-results.md` check 8 has a design that works for Arabic and Chinese), and a `/search/` page (`noindex`, `?q=` works, a plain "no results" state). | The search finds a known room or offer by name. It is usable by keyboard. It shows a plain error when the search API fails. |
| `analytics` | GA4 through a deferred loader, **opt-in**: an Accept/Decline card (refusing as easy as agreeing), choice kept in `localStorage`, and a "Cookie settings" link in the footer. Decline deletes the `_ga*` cookies. Staging is never counted. The card is a new design element, so show it to the owner. | With no ID there is no code. Before accepting there are no Google requests. Accept loads GA once; decline loads nothing. The footer link reopens the card. The owner approves the card's look. |
| `rss` | `/rss.xml` for the posts (published only), a `<link rel="alternate">` in every head, and the old feed URLs 301 to it (in `docs/url-rules.json`). | The feed validates and its item count equals the published posts. The old feed URLs answer 301 → 200. |
| `comments` | EmDash comments on the collections that had comments, plus the imported approved comments. Prove the 13-point list in runbook §9.2 (approval first, no email in the public API, moderation behind admin, spam control, input handling, CSRF, hashed IP with retention, caching, fails closed, form hidden until enabled, import counts, notifications without personal data, privacy text). | All 13 rows pass. The imported count equals the inventory's `comment_count` total. Three bot-style POSTs to staging are refused and nothing is stored. |

`builder` runs `npm run build` (clean) and the feature's tests. It never commits.

## 3. Verify (you)

Deploy to staging (after the owner's yes to push). Go through the feature's checklist on staging yourself and record each row as pass or fail, with its evidence, in `docs/integrations/$ARGUMENTS.md`. Run `node "S/build-check.mjs" --group integrate-$ARGUMENTS --base https://<staging> --pages "<the pages that show the feature>"`. It must exit 0: CSP and script errors are part of it.

**Done when** every checklist row passes, except the rows only the owner can do (a mailbox, a Brevo list, a booking), which go to the gate.

## 4. Stop at gate test-$ARGUMENTS

Run `STATE gate integrate:$ARGUMENTS --ask "Test $ARGUMENTS on staging using the steps in docs/integrations/$ARGUMENTS.md" --evidence docs/integrations/$ARGUMENTS.md --summary "<n>/<n> checklist rows pass"`.

Give the owner:
- the staging URL;
- the exact steps for the rows only they can check;
- the settings they must enter themselves, and where.

Then say: "Reply **approve test-$ARGUMENTS** when it works, or tell me what failed." On approval, run `STATE approve test-$ARGUMENTS --note "<their words>"`. Name the next scoped feature's command, or `/astro-conversion:harden` when none is left; don't run it.
