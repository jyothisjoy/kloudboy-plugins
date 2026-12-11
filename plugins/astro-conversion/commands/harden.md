---
description: Step 11 — load the approved redirects into EmDash, keep the old media URLs, add security headers and CSP, and prove verify:urls and verify:seo at 0 on staging
---
You run **step 11, harden**, of an astro-conversion project (runbook §10). Do this phase only. This step has no gate. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`; `S` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run in the project root. The staging URL is in `docs/environments.md`.

## 0. Can it run?

Run `STATE require harden`; on exit 2, show its message and stop. Every scoped `integrate` step must be done or skipped. Then run `STATE start harden`.

## 1. Build (delegate to `builder`)

Brief `builder` with the absolute project path and runbook §10.1–10.6 and §10.9. It does the following.

1. **Redirects.**
   - Re-run `node "S/url-rules.mjs" --check`: exit 0.
   - Load `docs/redirects.csv` into EmDash Redirects (D2): first locally with `npm run redirects:load -- docs/redirects.csv`, then on staging with `npm run redirects:load -- docs/redirects.csv https://<staging>`.
   - A real page always wins, and no rule may start at a kept page.
   - Make trailing-slash and case variants answer one 301, using middleware only where the rules don't cover them.
2. **Old media URLs.** Every `old_url` in `docs/image-map.csv` must keep answering 200 at its old path, including the size variants that appear in live `srcset`. Use runbook §10.5 option A or B: B for large media sets, A otherwise. Record the choice in `docs/environments.md`.
3. **Headers and CSP**, in middleware:
   - HSTS: `max-age=31536000`, with no `includeSubDomains` and no `preload`.
   - `nosniff`, a referrer policy and a permissions policy.
   - A nonce-based CSP per route group. It lists only the domains of the features scope said yes to. The admin group must still allow sign-in and media upload.
   - `X-Robots-Tag: noindex` on `/_emdash/*` and on staging.
4. **Security checklist** (runbook §10.9):
   - drafts are not reachable while logged out;
   - no permissive CORS;
   - `npm audit` shows no high or critical issues;
   - the container runs as non-root;
   - the lockfile is committed.

It runs `npm run build` (clean) and never commits.

## 2. Verify on staging (`bulk-worker` runs, then you re-run)

Deploy to staging after the owner's yes to push. Then run:
- `node "S/verify-urls.mjs" --base https://<staging>`. It must exit 0: keep, redirects (one hop to a 200), shadowing, media and sitemap all at 0 failures.
- `node "S/verify-seo.mjs" --base https://<staging> --staging`. It must exit 0. Every intended difference needs a rule with its reason in `docs/seo-explained.json`; add a rule only for a difference the owner approved (shape files, content rules, scope). Never add one to silence a regression.
- `node "S/build-check.mjs" --group harden --base https://<staging> --pages "<home, a post, one entry per content type, contact, search, 404>"`, plus `/_emdash/admin/` checked by hand for CSP errors. The result must be 0 CSP violations.

Run all three again yourself and read the JSON. **Done when** all three exit 0 against staging and the security checklist is complete.

## 3. Finish

Run `STATE finish harden --summary "verify:urls 0 failures (<n> URLs), verify:seo 0 unexplained (<n> pages), CSP 0 violations" --evidence docs/verify-urls.json`.

Tell the owner the counts and every explained SEO difference with its reason. The next command is `/astro-conversion:deploy`; name it, don't run it. On failure, run `STATE fail harden --reason "<one line>"` and show the failing rows.
