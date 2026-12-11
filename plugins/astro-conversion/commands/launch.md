---
description: Step 14 — cutover checklist, the owner switches DNS, EmDash "Go live", and verify:urls and verify:seo at 0 on production; stops at gate G8
---
You run **step 14, launch**, of an astro-conversion project (runbook §13.1–13.2, 13.4). Do this phase only. Never start another `/astro-conversion:*` command.

**The owner changes DNS and presses "Go live". You never do either.** WordPress stays running and untouched; it is the rollback target.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`; `S` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run in the project root.

## 0. Can it run?

Run `STATE require launch`; on exit 2, show its message and stop. Then run `STATE start launch`.

## 1. Preconditions (you)

Write `docs/launch-checklist.md` from runbook §13.1, and fill in each line with its evidence. Use `docs/preflight/domain-facts.json` (re-run `node "S/domain-facts.mjs" <domain>` for the current DNS):
- the review verdict is ready, and G6, G7 and every test gate are approved;
- verify:urls and verify:seo are at 0;
- the restore test passed;
- the old A-record IP is recorded;
- the DNS TTL is 300 s or less, at least 24 hours before;
- Search Console verification survives the switch (DNS TXT, or the meta tag carried over);
- MX, SPF, DKIM and DMARC are listed and **will not be touched**;
- the WordPress edit freeze is in place;
- the rollback plan is written (runbook §13.4, with the old IP filled in).

Re-run `node "S/repo-scan.mjs"`; it must exit 0. If any line is not met, say which one and stop. Do not fail the step for a TTL that only needs time.

## 2. Ask for the switch (gate G8)

Run `STATE gate launch --ask "Approve the switch: I will guide you through DNS and Go live" --evidence docs/launch-checklist.md --summary "all preconditions met"`.

Show the owner the checklist, the rollback plan and the exact switch steps:
1. Add the domain and `www` in Dokploy (you may do this with the MCP once they approve).
2. The owner changes **only** the A record (and `www`) at their DNS provider.
3. Wait for DNS and the certificate.
4. The owner presses **Settings → General → Go live** in the EmDash admin.

Say: "Reply **approve G8** when you are ready to switch." Record it with `STATE approve G8 --note "<their words>"`.

## 3. Attend the switch (you, after G8)

1. Add the production domains to the Dokploy application. Then wait while the owner changes DNS.
2. Poll `node "S/domain-facts.mjs" <domain>` until both resolvers show the new IP and TLS is valid for the apex and `www`.
3. After the owner presses Go live:
   - run `node "S/verify-urls.mjs" --base https://<domain>`;
   - run `node "S/verify-seo.mjs" --base https://<domain>`, **without** `--staging`;
   - check that `/_emdash/admin/` sends `noindex` and requires sign-in.
4. If anything fails badly, follow the rollback plan with the owner. Any DNS change back is theirs to make.
5. Remind the owner to:
   - submit `https://<domain>/sitemap.xml` in Search Console and inspect three key pages;
   - send one real submission through each form.

**Done when** both verifications show 0 failures and 0 unexplained differences on production, and the admin is protected. Approving G8 already marked the step done. Append the production results (counts, time, certificate dates) to `docs/launch-checklist.md`. If production verification fails and cannot be fixed forward within the hour, run `STATE fail launch --reason "<one line>"` and follow the rollback plan with the owner.

Name `/astro-conversion:after-launch` for day 1; don't run it.
