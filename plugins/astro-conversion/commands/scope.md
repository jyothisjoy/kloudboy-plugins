---
description: Step 2 — ask the owner yes/no for every optional feature and hotel content type; "no" items are skipped everywhere after; stops at the scope gate
---
You run **step 2, scope**, of an astro-conversion project. Do this phase only, then stop at its gate. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`, run in the project root.

## 0. Can it run?

Run `STATE require scope`. On exit 2, show its message and stop. Then run `STATE start scope`.

Read `docs/preflight/wordpress.md` and `docs/inputs.md` for what the site uses today.

## 1. Ask

Ask the owner one yes/no question per item. Use the question tool, up to four questions at a time. Each question carries a one-line cost/benefit. Recommend the option that matches what the live site uses today (from `wordpress.md`). If the site uses something today and the answer is "no", say that its URLs will redirect.

**Features** (state keys in brackets):

| Feature | Benefit | Cost |
|---|---|---|
| Contact/enquiry forms [`forms`] | Enquiries keep arriving, stored in the admin | Email provider needed; spam protection to maintain |
| Popups + Brevo sign-up [`popups`] | Keeps growing the mailing list (email + WhatsApp) | Brevo, reCAPTCHA and ipapi keys; consent wording |
| Mirai booking engine [`mirai`] | Direct bookings from the site | Embed details from the owner; CSP and consent entries |
| 123compare rate comparison [`123compare`] | Shows the direct rate beats OTAs | Embed details from the owner; loads a third-party script |
| Site search [`search`] | Visitors find rooms, offers and posts | Custom Postgres search to build and test (D5) |
| Analytics + consent [`analytics`] | Traffic and booking data | Consent banner; privacy text |
| RSS feed [`rss`] | Keeps feed readers and old feed URLs working | Small; another URL to keep valid |
| Comments [`comments`] | Guest discussion on posts | Moderation, spam, a 13-point security checklist (runbook §9.2) |

**Languages** (D17; state key `lang:<code>`): only when `wordpress.md` lists more than one language. Name the default language first; it is always kept: record it with `lang:<code>=default` without asking. Ask yes/no for each other language, with its page count from `wordpress.md`. Recommend yes for every language the site serves today. A "no" means its URLs 301 to the same page in the default language (decided in `url-decisions`), and it loses its own search results. A one-language site records only `lang:<code>=default`.

**Content types** (metahotels-core; state key `type:<name>`): `hotel`, `hotel_room`, `offer`, `facility`, `hotel_surrounding`, `destination`, `restaurant`, `meeting`, `career`. Ask only about the types the site has. A type with published entries defaults to yes. A type with none defaults to no ("not used today; can be switched on later"). Posts and pages are always in.

## 2. Record

1. Run `STATE scope <key>=yes|no …` with every answer, e.g. `STATE scope comments=no rss=yes type:career=no lang:en=default lang:ar=yes lang:de=no`. A "no" feature marks its `integrate:<feature>` step **skipped**.
2. Write `docs/scope.md`: a table of every item with the answer, the reason given and today's usage, plus "Answered by the owner on <date>". Add one line per answer to the decision log in `docs/PRD.md`.

## 3. Stop at the gate

Run `STATE gate scope --ask "Confirm the answers in docs/scope.md" --evidence docs/scope.md --summary "<n> features kept, <n> skipped; <n> content types; <n> languages"`.

Show the owner the table, then: "Reply **approve scope** to confirm, or tell me what to change." When they approve, run `STATE approve scope --note "<their words>"`. If they change an answer, run `STATE scope` with the new answer, update `docs/scope.md`, and ask again. The next command is `/astro-conversion:inventory`; name it, don't run it.
