---
description: Step 12 — production Dokploy app and PostgreSQL service, domains, health check, rollback, scheduled backups and one restore test; stops at gate G7 while the owner enters the secrets
---
You run **step 12, deploy**, of an astro-conversion project (runbook §11). Do this phase only, then stop at its gate. Never start another `/astro-conversion:*` command. The live site's DNS is **not** changed here; that happens in `launch`.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`; `S` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run in the project root.

## 0. Can it run?

Run `STATE require deploy`; on exit 2, show its message and stop. Then run `STATE start deploy`.

## 1. Create production (you, Dokploy MCP, with the owner)

Ask the owner, in one message, to confirm:
- the Dokploy server;
- the production project name;
- the S3-compatible backup destination already set up in Dokploy (**Destinations**). If there is none, ask them to add it and press *Test connection*; never take its keys in chat.

Then use the Dokploy MCP. Use create and read tools only, and touch nothing outside this project:
1. Create the project `<site>-production`, containing a PostgreSQL 16 service and an application built from the repo's Dockerfile on the `main` branch.
   - Set the health check on `/healthz`.
   - Set the update order so that a failing health check keeps the old container.
   - Add a temporary hostname (e.g. `new.<domain>`) with HTTPS. The real domain is added in `launch`.
2. Set up backups:
   - a **database backup** of the Postgres service to the destination, every night with retention;
   - a **volume backup** of the media volume, if media is stored on a volume.

## 2. Secrets (gate G7: the owner)

The **owner** enters every secret in Dokploy themselves:
- the database URL;
- `EMDASH_SITE_URL` (the production origin);
- the encryption key, which they also store in their password manager;
- the OAuth app;
- the import token;
- the feature keys.

List the variable names from `.env.example` and the feature settings, and say where each one goes. **Never ask for a value in chat, and never read values back from the MCP.**

## 3. Load and prove (delegate to `builder`, then you)

After the owner confirms the secrets are in:
1. Deploy. `https://<temporary host>/healthz` must answer 200.
2. Load the content:
   - `npm run distro:push -- https://<temporary host> migration/out`;
   - `npm run redirects:load -- docs/redirects.csv https://<temporary host>`.
   Staging mode stays on.
3. Run `node "S/verify-urls.mjs" --base https://<temporary host>` and `node "S/verify-seo.mjs" --base https://<temporary host> --staging`. Both must exit 0.
4. **Rollback test:** deploy a commit whose `/healthz` fails (on a throwaway branch, never `main`). The previous container must keep serving. Then redeploy the good image.
5. **Restore test** (runbook §11.7):
   - run the database backup manually and restore it into a throwaway Postgres service and app;
   - count the entries per collection against the payloads and open five pages;
   - then remove the throwaway service, after the owner says yes.
   A backup that was never restored does not count.

Record everything in `docs/environments.md`: the production project, temporary host, backup schedule, and the restore test result with its counts. Record no secrets.

## 4. Stop at gate G7

Run `STATE gate deploy --ask "Confirm the secrets are entered and the production site at https://<temporary host> works; restore test passed" --evidence docs/environments.md --summary "health OK, rollback tested, restore tested (<counts>), verify 0/0"`.

Then say: "Reply **approve G7** to approve, or tell me what to change." On approval, run `STATE approve G7 --note "<their words>"`. The next command is `/astro-conversion:review`; name it, don't run it.
