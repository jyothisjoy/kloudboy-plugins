---
description: Step 7 — install the MetaHotels EmDash distro at a pinned version with local PostgreSQL, enable only the scoped types and features, and prove one entry of each type renders at its old URL with its exact title
---
You run **step 7, setup**, of an astro-conversion project (runbook §6, distro contract `${CLAUDE_PLUGIN_ROOT}/docs/distro-contract.md`). Do this phase only. This step has no gate. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`; `S` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run in the project root.

## 0. Can it run?

Run `STATE require setup`. On exit 2, show its message and stop. Check the tools:
- Node 22.23.4+;
- npm;
- git;
- Docker, for the local PostgreSQL and the image build;
- Chrome or Edge.

Name anything missing and stop. Then run `STATE start setup`.

## 1. Pick the distro version

The distro is D14's `MetaXemdash`, at `https://github.com/jyothisjoy/MetaXemdash` (D19; `site.repo` in the state file is the project's own repo). Use the local copy `C:\WorkingTree\MetaXemdash` only if the remote cannot be reached. List its tags (`git ls-remote --tags <repo>`) and take the newest `vX.Y.Z`.

If it has **no tags**, the distro is not released yet. Run `STATE fail setup --reason "distro has no release tag"`, tell the owner, and stop.

Run `STATE distro <tag>`.

## 2. Install (delegate to `builder`)

Brief `builder` with the absolute project path, the distro location and the tag. It does the following, checking each step before the next:

1. Install the distro.
   - `git clone --depth 1 --branch <tag> <repo>` into a temporary folder, then copy its files into the project root.
   - **Never overwrite** `docs/`, `.astro-conversion/`, `CLAUDE.md`, `.claude/`, `.gitignore`, `PRODUCT.md` or `migration/`.
   - Merge the distro's `.gitignore` lines into the project's.
2. Write the site config: `node "S/distro-config.mjs" --name "<hotel name>" --timezone <zone> [--blog-prefix <prefix>]`. The values come from `docs/preflight/wordpress.md`, and the blog prefix from `docs/url-rules.json`.
3. Start the local database.
   - Run `docker run -d --name <project>-pg -e POSTGRES_PASSWORD=<generated> -p 5432:5432 -v <project>-pgdata:/var/lib/postgresql/data postgres:16`.
   - Write `.env` from `.env.example`, with `DATABASE_URL` pointing at it and generated local values for any other secrets. `.env` is gitignored; **never print its values**.
4. Install and build.
   - Run `npm ci` (or `npm install` when there is no lockfile), `npm run db:migrate` and `npm run distro:check`.
   - `distro:check` must list exactly the scope-yes types, features and languages.
   - Run `npm run build`: 0 errors, 0 warnings.
5. Load and check one sample entry per enabled type.
   - Run `node "S/migrate-extract.mjs" --limit 1` (one URL of each type in each language), then `node "S/migrate-media.mjs"`.
   - Run `pg_dump` to `migration/backups/setup-<date>.sql`, then `npm run distro:import -- migration/out --backup-taken`.
   - Start the dev server and run `node "S/migrate-verify.mjs" --base http://localhost:4321`. **exists**, **title** and **description** must be 0; record the other gates as they are, since `migrate` owns them.
6. Run `docker build .`; it must succeed with no secrets.

`builder` never commits and never writes to the live site.

## 3. Staging (you, with the owner)

Staging is where the owner tests the features from `integrate` onwards. Ask the owner, in one message, for:
- the Dokploy server to use (the Dokploy MCP servers connected in this session);
- a staging hostname they control (e.g. `staging.hotel.example`);
- permission to push the project to its git remote.

Do nothing until they answer. Then:
1. Push the project to its remote, after the owner says yes. Check the commits first: no AI attribution and no `.env`.
2. With the Dokploy MCP, create a project `<site>-staging` containing:
   - a PostgreSQL 16 service;
   - an application built from the repo's Dockerfile, with the staging domain and HTTPS and a volume mounted on `/app/uploads` (the media);
   - a health check on `/healthz`;
   - `npm run db:migrate` run in the app container before its first start (distro contract §3).

   Use create tools only; never touch other projects.
3. The **owner** enters the environment values in Dokploy: `DATABASE_URL` (from the Postgres service page) and `EMDASH_ENCRYPTION_KEY` (generated with `npx emdash secrets generate`). The site origin is in `metahotels.config.json`, not an environment value. Never ask for them in chat, and never read them back from the MCP.
4. Write `docs/environments.md`: the local, staging and (later) production URLs, the Dokploy project names and the distro tag. No secrets. Later commands read the staging URL from it.
5. Deploy, then check that `https://<staging>/healthz` answers 200 and every page sends `noindex` (staging mode is on).

## 4. Verify (you)

Re-run `npm run distro:check` and `node "S/migrate-verify.mjs" --base http://localhost:4321` yourself. Read `docs/migration-report.json`.

**Done when**:
- the distro is pinned in the state file;
- `distro:check` matches the scope;
- the build is clean and the Docker image builds;
- one entry of each enabled type answers 200 at its old URL with its exact old title;
- staging answers on `/healthz` and sends `noindex`.

## 5. Finish

Run `STATE finish setup --summary "distro <tag>; <n> types and <n> features enabled; samples render with exact titles" --evidence docs/migration-report.json`.

Tell the owner:
- what was installed;
- the staging address;
- that the site runs locally at http://localhost:4321 in staging mode (noindex);
- that the admin is at `/_emdash/admin/`, where they register their passkey.

The next command is `/astro-conversion:migrate`; name it, don't run it.

If a step fails, run `STATE fail setup --reason "<one line>"`, show the failing output, and stop.
