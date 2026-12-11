# Runbook: WordPress → Astro + EmDash, deployed on Dokploy

**A reproducible procedure for rebuilding a WordPress/Elementor site, based on the jyothisjoy.com rebuild.**

| | |
|---|---|
| Version | 1.1, 11 Dec 2026 (1.0 plus the launch-week lessons: Sections 9.1, 9.2, 9.6, 9.7, 13.3, 13.5, rows 31-37 of Section 17, and Section 22) |
| Source project | `jyothisjoy.com`, rebuilt 30 Nov – 4 Dec 2026 (39 commits, last reference commit `90ce346`). Repo: `C:\WorkingTree\joejoy` |
| What that project used | Astro 7 (static) + Sveltia CMS + Cloudflare (Workers static assets, D1, Access, Turnstile) |
| What this runbook targets | Astro 7 (server-rendered, Node adapter) + **EmDash** CMS + **Dokploy** (Docker, Traefik) |
| Who runs it | A human owner who approves decisions, plus an AI coding agent (Claude Code) that does the work through sub-agents |

---

## 0. How to read this runbook

### 0.1 The three labels (read this first)

The reference project did **not** use EmDash or Dokploy. The *process*, the *checks* and the *design work* were proven on a real site. The *EmDash and Dokploy implementation* below comes from their official documentation (read 11 Dec 2026) and has **not yet been run end to end**. Every step carries one label so you always know how much to trust it:

| Label | Meaning |
|---|---|
| **[PROVEN]** | Done in the jyothisjoy.com project, with evidence (commands, test results, deployed checks). Reproduce as written. |
| **[ADAPTED]** | The process and the check are proven. The tool underneath changed (Sveltia → EmDash, Cloudflare → Dokploy), so the commands come from the new tool's documentation and have not been run by us. Run the spike in Phase 3 before relying on them. |
| **[VERIFY]** | An assumption, a gap in the docs, or a risk. Test it first and write the answer into your decision log. Section 20 lists every one. |

### 0.2 Conventions

- `{{PLACEHOLDER}}` is a value you supply: `{{SITE}}` (e.g. `example.com`), `{{OLD_ORIGIN}}` (`https://example.com`, the live WordPress site), `{{REPO}}`, `{{OWNER}}` (the human), `{{DOKPLOY}}` (your Dokploy panel URL).
- Every step has **Do**, **Done when** (a check you can run) and, where relevant, **Owner approval** (a human decision the agent must not make alone).
- Commands are for Windows + PowerShell or Git Bash, but the scripts are cross-platform Node (`.mjs`), with no bash-only npm scripts.
- "The agent" means Claude Code; "sub-agent" means one of the four role agents in Section 3.
- Dates and counts quoted from the reference project are examples of what "good" looked like, not requirements.

### 0.3 Non-negotiables (carried over from the reference project)

1. **Search ranking preservation is the #1 requirement.** Same URL, or a one-hop 301 to a 200; same `<title>`, meta description, canonical, Open Graph and structured data. Everything else is negotiable.
2. **The look stays the same** unless the owner approves a change. Only accessibility, performance, responsive and consistency fixes are allowed without asking.
3. **The owner's content stays the owner's.** No rewording. Spelling fixes only, from a list the owner approves.
4. **Nothing irreversible happens without the owner:** switching DNS, creating keys or secrets, entering credentials, publishing, deleting.
5. **Never trust a green check you did not re-run.** Sub-agents report; the main session verifies (Section 3.6).
6. **No AI attribution anywhere** in commits, PRs or code comments (a repo policy in the reference project; keep it if your client wants it).

---

## 1. What was built, and what changes with EmDash and Dokploy

### 1.1 The reference result (jyothisjoy.com)

A portfolio and blog with **50 posts, 3 articles, 82 case studies, 12 pages, a 150-image-plus media set, comments, search, RSS, forms, a contact popup**, rebuilt to look and move like the original, launched on its own domain on 3 Dec 2026 with every old URL accounted for (330 inventory rows: 151 kept, 179 redirected; 777 extra WordPress-variant redirects; 733 old image URLs kept alive).

### 1.2 Architecture: before and after

**Reference build (Cloudflare):**

```
GitHub repo (Astro + Markdown content)
   │ push / CMS commit
   ▼
Cloudflare Workers Builds → static site (Workers static assets) ── jyothisjoy.com
   ├─ /admin        → Sveltia CMS ── GitHub OAuth ── Worker `jyothisjoy-auth`
   ├─ /api/*        → Worker + D1: comments, redirects, admin pages (Cloudflare Access)
   ├─ forms         → Web3Forms (hCaptcha, honeypot)
   └─ search        → Pagefind (static index, built at build time)
```

**This runbook's target (Dokploy):**

```
GitHub repo (Astro code only; content is NOT in Git)
   │ push → Dokploy auto-deploy (GitHub provider)
   ▼
Dokploy (Traefik reverse proxy, Let's Encrypt)  ── https://{{SITE}}
   └─ ONE Docker container: Astro 7 SSR (@astrojs/node, standalone) + EmDash
        ├─ /_emdash/admin     → EmDash admin (passkeys, GitHub login)
        ├─ /_emdash/api/*     → EmDash APIs (content, media, auth, search, comments)
        ├─ SQLite file        ┐ named Docker volume `emdash-data` → /app/data
        ├─ uploads (optional) ┘ (or S3-compatible bucket for media)
        └─ public site        → rendered on demand, route-cached (memoryCache)
   Backups: Dokploy Volume Backups → S3 destination
   Forms: Web3Forms (unchanged)
```

### 1.3 The big differences you must plan for

| # | Change | Consequence |
|---|---|---|
| 1 | **Static output → server rendering.** EmDash content is read from a database at request time. | You need a running Node process and a persistent volume. Performance depends on route caching, not on a CDN. Re-measure Lighthouse/LCP early (Phase 5). |
| 2 | **Content moves out of Git.** Markdown files + Zod schemas become entries in EmDash's database (rich text is *Portable Text*, not Markdown). | Backups are now critical. Content edits no longer trigger deploys. Your Markdown migration scripts must target EmDash (import tool or CLI/REST), not `.md` files. |
| 3 | **CMS auth.** Sveltia + a custom GitHub OAuth Worker + Cloudflare Access → EmDash passkeys and built-in GitHub/Google/Microsoft login. | The entire `workers/auth` Worker and the Access policy disappear. |
| 4 | **Redirects.** `_redirects` + a D1-backed redirect Worker + custom admin page → EmDash's **Redirects** admin (301/302/307/308/410/451, patterns, 404 log) plus seed-file redirects. | The custom redirect system is not rebuilt. Host-level redirects (www, http→https) move to Traefik (Dokploy "Redirects"). |
| 5 | **Comments.** Custom Worker + D1 + Turnstile → EmDash's built-in comments (`commentsEnabled` on a collection). | **[VERIFY]** moderation UI, spam controls and import fidelity; the EmDash guides index has no comments guide, so test in a spike. |
| 6 | **Search.** Pagefind (build-time static index) → EmDash built-in full-text search (SQLite FTS5). | **[VERIFY]** FTS5 exists in your Node image. Pagefind cannot index DB-backed pages at build time. |
| 7 | **Security headers/CSP.** `_headers` + build-time script-hash CSP (Cloudflare feature) → Astro middleware and/or Traefik headers. | Static `_headers` does nothing on Node. Hash-based CSP does not suit server-rendered pages; plan a nonce-based CSP. |
| 8 | **Old image URLs.** Build-time copy into `dist/wp-content/uploads` → copy into `public/wp-content/uploads` (served by the Node adapter) or exact-match EmDash redirects. | Same outcome, different place. |
| 9 | **Deploy & hosting.** Workers Builds, `wrangler.jsonc`, preview URLs, Cloudflare DNS → Dockerfile, Dokploy application, domains/Let's Encrypt, volume backups, health checks, rollbacks. | New Phase 7 (written from Dokploy docs; **[ADAPTED]**). |
| 10 | **Everything else is unchanged:** brand extraction, design reference, motion measurement, templates and CSS, forms (Web3Forms), analytics consent, RSS, SEO parity checks, accessibility and performance gates, the sub-agent method, the review gates. | These are the most valuable, fully proven parts. |

### 1.4 Artifact map: reference project → this runbook

| Reference artifact | What it was | Replace with |
|---|---|---|
| `public/admin/config.yml`, `index.html` | Sveltia CMS config | `seed/seed.json` + EmDash admin (`/_emdash/admin`) |
| `src/content.config.ts` (Zod) | Content schemas | EmDash collections/fields (seed or Content Types UI) + generated `emdash-env.d.ts` |
| `src/content/**/*.md` | Content | EmDash database (imported) |
| `workers/auth/` | GitHub OAuth proxy Worker | EmDash `authProviders: [github()]` |
| `workers/comments/` + D1 + `/admin/comments/` | Comments + moderation | EmDash comments **[VERIFY]** |
| `docs/redirects-design.md`, `scripts/redirects-*.mjs`, `public/_redirects` | Redirect system | EmDash Redirects + seed `redirects[]`; Traefik for host rules |
| `public/_headers`, `scripts/build/headers.mjs` | Headers/CSP | `src/middleware.ts` + Traefik |
| `scripts/build/copy-old-images.mjs` | Keep old image URLs | Copy into `public/wp-content/uploads/` at build |
| `wrangler.jsonc`, Workers Builds | Build/deploy | `Dockerfile` + Dokploy application |
| Cloudflare Access on `/admin*` | Admin protection | EmDash auth (+ optional Traefik basic auth) |
| `docs/*.md`, `scripts/check-*.mjs`, `scripts/migration/*` | Plan, design docs, verification scripts | **Reuse** (with data-source changes in Section 10) |

---

## 2. The operating model (how the work gets done)

This is the part of the project that made it fast and checkable. Reproduce it exactly.

### 2.1 The loop

```
Owner decision ─▶ Plan task (with a "Done when") ─▶ Brief a sub-agent ─▶ Sub-agent builds + self-verifies
        ▲                                                                              │
        │                                                                              ▼
Owner approves ◀─ Main session re-runs the checks itself ◀─ Report (evidence, deviations, gaps)
                                   │
                                   ▼
                        Independent reviewer (read-only)
                        for sign-offs and the launch review
```

### 2.2 The four sub-agents **[PROVEN]**

Create `.claude/agents/<name>.md` with a one-line `description` (what it is for) and a `model`:

| Agent | Model | Use for | Notes |
|---|---|---|---|
| `architect` | Opus | Content schema, security design, redirect-map judgement, UX shaping (impeccable `init`/`shape`/`document`/`critique`), URL decisions | Produces specs and decisions, not bulk code |
| `builder` | Sonnet | Day-to-day building: components, pages, migration scripts, forms, headers, QA fixes | Default implementation agent |
| `bulk-worker` | Haiku | Mechanical work: crawls, SEO metadata capture, running Lighthouse/axe and summarising | "Do not make judgement calls; list ambiguous items" |
| `reviewer` | Opus, tools: Read/Grep/Glob/Bash only | Independent sign-offs and the launch review | **Read-only. Never the agent that built the work.** |

`.claude/settings.json` (keeps commits owner-authored):

```json
{ "model": "opusplan", "attribution": { "commit": "", "pr": "", "sessionUrl": false } }
```

### 2.3 What a good brief contains **[PROVEN]**

Every sub-agent prompt in the reference project had these parts, and the ones that skipped one caused rework (Section 21). Copy the templates in Appendix A.

1. **Task and plan reference** ("task 3.1 in `docs/IMPLEMENTATION_PLAN.md`").
2. **Where to work, with absolute paths.** Say "main checkout `{{REPO_DIR}}`, never any `.claude\worktrees\...` folder".
3. **Spec documents to read, in priority order** (`CLAUDE.md`, PRD, design reference, the approved plan).
4. **Binding owner rules** quoted verbatim ("keep everything as is except spelling").
5. **Scope limits**, including what the agent must NOT touch (other agents are working in the same tree).
6. **Verification required**: the exact commands and the numbers that must be reported, with "verify by looking at it, not only by a green build".
7. **Hard prohibitions**: "do NOT stage, commit or push", no deploys, no Cloudflare/Dokploy changes, no logins, no form submissions, no secrets.
8. **Report format**: files changed, evidence, honest list of what still differs, decisions made on the owner's behalf, what was not done.
9. **"The owner is asleep/away: decide small things and record them"** when you want it to continue unattended (and list what it still must not decide).

### 2.4 Owner approval gates **[PROVEN]**

The agent stops and asks at each of these. Put them in the plan.

| Gate | What the owner approves | How to make it reviewable |
|---|---|---|
| G1 | URL fate decisions (keep / 301 / 410) | A one-page table of rules with row counts, not a 330-row CSV |
| G2 | Design reference matches the live site | **A visual page** (screenshots beside the live site), never an `.md` file. Owners cannot judge a Markdown file |
| G3 | Product brief (`PRODUCT.md`) and content rules | Eight plain-language bullets plus the open questions with a recommendation each |
| G4 | Layout plan for each template group | Bullets of what visitors will see and any visible difference from the old site |
| G5 | Content rules | e.g. "keep everything as is except spelling", plus the exact spelling list |
| G6 | Side-by-side visual review of the build | Preview URL with screenshots at 1440 / 834 / 390 px |
| G7 | Keys, secrets, access policies, consent and privacy text | Owner creates/enters them; the agent never sees secret values |
| G8 | Launch (DNS switch) | After the independent review and the owner-only items are done |

### 2.5 Working unattended **[PROVEN]**

When the owner is away, the agent may continue, but still must not: switch DNS, create or paste keys/secrets, change access rules or security settings, publish content from the CMS, delete data, or send test submissions. Record every decision taken on the owner's behalf in the plan so it can be reversed.

### 2.6 Verify, do not trust **[PROVEN]**

After every sub-agent report, the main session re-runs: `npm run build`, `npm test`, the migration verify, the SEO verify, the URL verify, a secrets scan, and a privacy scan (Appendix C). Real examples of why:

- A sub-agent reported "titles previously held WordPress values" for a CSV. Diffing against the committed file showed the columns had been empty.
- A sub-agent reported "nothing committed" and had in fact pushed.
- The first independent review found redirect gaps that the builders' own checks could not see because those URLs were not in the inventory.

### 2.7 Repository bootstrap files

Create these before any build work. Skeletons are in Appendix B.

- `CLAUDE.md`: project paragraph, git rules, coding principles, model routing, stack table, SEO guardrails, commands, useful paths.
- `docs/PRD.md`: summary, goals, non-goals, users, information architecture, functional requirements, SEO requirements, non-functional requirements, design, architecture, phases, **acceptance criteria**, open questions, decision log.
- `docs/IMPLEMENTATION_PLAN.md`: phases and tasks, each with a tag (`[Opus]`/`[Sonnet]`/`[Haiku]`), a **Done when**, and dated progress notes. Tick a task only when its whole scope is done.
- `.claude/agents/*.md`, `.claude/settings.json`.
- `.gitignore`: `node_modules/ dist/ .astro/ .env .env.* .dev.vars migration/raw/ .claude/worktrees/ .impeccable/hook.cache.json` (+ your data and upload paths from Section 14).


---

## 3. Phase 0: Preflight (inputs, safety checks, decisions, bootstrap)

**Goal:** know everything that could hurt the migration before writing code, and have the owner's inputs queued.

### Step 3.1 Collect the owner's inputs **[PROVEN]**

Send the owner this list on day one. Items marked ◆ block a later phase if missing.

| # | Item | Why | Needed by |
|---|---|---|---|
| 1 ◆ | WordPress **WXR export**: Tools → Export → *All content* | Source of dates, categories, slugs, comment counts, old slugs, drafts list | Phase 1 |
| 2 ◆ | A copy of `wp-content/uploads` (or confirm the files are publicly reachable) | Media migration; WXR holds URLs, not bytes | Phase 4 |
| 3 | Elementor **Kit export** (Site Settings → Export kit) | Exact global colours/fonts, template JSON | Phase 2 |
| 4 ◆ | **Search Console data**: Performance → Pages, last 12 months (export), plus how the property is verified (DNS vs file vs meta tag) | URL decisions; keep verification alive at cutover | Phase 1, 10 |
| 5 | GA4 measurement ID (or "no analytics") and the consent decision | Analytics | Phase 6 |
| 6 | Web3Forms access key (and captcha choice) | Forms | Phase 6 |
| 7 ◆ | DNS control (registrar or Cloudflare), ability to lower TTL, current host IP | Cutover and rollback | Phase 10 |
| 8 ◆ | Dokploy server (IP, SSH, root) or an existing Dokploy panel URL | Deployment | Phase 8 |
| 9 | S3-compatible bucket for backups (and media, if not on the volume) | Backups | Phase 8 |
| 10 | Who is allowed into the CMS (emails) and which login (passkey / GitHub) | Auth | Phase 8 |
| 11 | Mail provider facts (where does `@{{SITE}}` mail live?) | EmDash magic-link/notification email | Phase 6 |
| 12 | Legal text owners: privacy policy, terms, cookie/consent wording | Compliance | Phase 6 |

The owner never pastes secrets into chat. Secrets go into Dokploy's environment tab (or the CMS settings), entered by the owner.

### Step 3.2 Safety checks on the live domain **[PROVEN]**

Run these before the plan is written; record the results in the PRD "Background" section.

```powershell
# Where does mail live? (Enabling mail routing on the apex would replace these.)
Resolve-DnsName {{SITE}} -Type MX -Server 1.1.1.1
Resolve-DnsName {{SITE}} -Type TXT -Server 1.1.1.1      # SPF / verification records
Resolve-DnsName {{SITE}} -Type A   -Server 1.1.1.1      # the rollback target IP
Resolve-DnsName www.{{SITE}} -Type CNAME -Server 1.1.1.1

# Is the www certificate valid? (It was NOT on the reference site.)
curl.exe -sS -o NUL -w "%{http_code}`n" https://www.{{SITE}}/

# What does the live home page claim about itself?
curl.exe -s {{OLD_ORIGIN}}/ | Select-String -Pattern '<title>|rel="canonical"|name="robots"|google-site-verification'
```

Record: the A record IP (**rollback target**), MX provider, SPF includes, TLS status of apex and `www`, whether Search Console verification is a DNS TXT (survives the move) or a file/meta tag (must be recreated), WordPress/Elementor/Rank Math versions, active forms plugin, comment count, and whether any redirect plugin holds custom rules (export them: they must become redirects).

**Reference-project lesson:** the apex's mail was at Zoho. The first design used Cloudflare Email Routing for comment alerts; that would have replaced the MX records and broken the owner's mailbox. Check MX *before* designing any email feature.

### Step 3.3 Server preflight for Dokploy **[ADAPTED] / [VERIFY]**

- A Linux VPS with Docker (Dokploy's installer sets this up), ports **80, 443** open to the world and the Dokploy panel port (default 3000) reachable only to you. Check current minimum RAM/disk in the Dokploy install docs; builds of an Astro + EmDash image are memory-hungry.
- Dokploy's own "Going Production" guide warns that building on the production server can exhaust RAM and freeze everything on it. Two safe options:
  1. **Build in CI and deploy a registry image** (recommended for production): GitHub Actions builds the Docker image, pushes to GHCR, and calls Dokploy's deploy API or webhook. Application source type = *Docker*.
  2. **Dokploy build server** (Advanced → Build Server): builds on a separate machine, pushes to your registry, deployment servers pull. Applications only.
  For a small site you may start with Dokploy building from Git on a server with enough RAM, but add swap, set a memory limit on builds, and plan to move to option 1 if a build ever stalls.
- Create the Dokploy objects with a clear naming plan: Project `{{SITE}}`, Environments `production` (and `staging`), Applications `{{SITE}}-web` and `{{SITE}}-web-staging`.
- Decide where Dokploy's own panel lives (its own subdomain with HTTPS; not on the site's domain).

### Step 3.4 Architecture decisions to settle now (write each in the PRD decision log) **[ADAPTED]**

| Decision | Options | Recommendation |
|---|---|---|
| Rendering | (a) Full SSR; (b) SSR + prerender where EmDash allows it | Start with (a) + route caching; measure LCP; only then consider (b) **[VERIFY]** |
| Media storage | Local volume vs S3-compatible bucket | S3 bucket for production (survives the server, simpler backups); local volume for the first spike |
| Database | SQLite (single container) vs libSQL/Postgres | SQLite on a named volume, **one replica only** (see Section 11) |
| Comments | EmDash built-in vs custom service | EmDash built-in; spike first **[VERIFY]** |
| Search | EmDash FTS5 search | Check FTS5 in your image (Section 6.6) **[VERIFY]** |
| Staging | Separate Dokploy app + EmDash "staging" mode | Yes (Section 11.9) |
| CDN | None, or Cloudflare proxy in front for caching | None at first; add later if TTFB needs it (changes Let's Encrypt/SSL mode: Section 13.6) |
| Admin protection | EmDash auth only vs + Traefik basic auth/IP allowlist | EmDash auth; add an IP allowlist if the admin team is fixed |

### Step 3.5 Bootstrap the repo and the plan **[PROVEN]**

```powershell
mkdir {{REPO_DIR}}; cd {{REPO_DIR}}; git init -b main
# Private GitHub repo (content is not in Git in this build, but secrets/config are sensitive)
```

1. Write `CLAUDE.md`, `docs/PRD.md`, `docs/IMPLEMENTATION_PLAN.md`, `.claude/agents/*.md`, `.claude/settings.json`, `.gitignore` (skeletons in Appendix B).
2. Put the **acceptance criteria** in the PRD (Section 15 is the template). They are what the final reviewer checks.
3. Commit the bootstrap. From now on commit only when the owner has asked.

**Done when:** inputs requested and tracked; DNS/mail/TLS facts recorded; architecture decisions logged; repo bootstrapped; plan has every phase with a Done-when.

---

## 4. Phase 1: Inventory and SEO baseline (before any build work)

**Goal:** a complete, verified list of every URL the old site has, the exact SEO metadata each page has today, and an approved decision for every URL. This is the contract the rebuild is tested against.

Create `migration/raw/` (gitignored) for the exports. It contains commenters' emails and IPs: **never copy comment data into the repo, a report or an external service.**

### Step 4.1 Understand the export **[PROVEN]**

Write a tiny script that tallies the WXR by `post_type`/`post_status` (use the file tool to write it: shell heredocs mangle regex backslashes, see Section 17). Reference results: 50 published + 31 draft posts; 3 + 2 articles; 82 + 11 case studies (a custom post type); 12 pages; 604 attachments; only a handful of custom SEO meta (Rank Math title/description on 8 and 7 entries), which proved that **titles and descriptions must be captured from the live pages**, not from the export.

Also check which post types are built with Elementor (`_elementor_data` meta): their `content:encoded` may be unreliable. In the reference project all 82 case studies were Elementor-built; text was taken from the *rendered live pages* instead (Section 7).

### Step 4.2 Build the URL inventory **[PROVEN]**

**Do** (agent: `builder`, crawl; `bulk-worker` for formatting):

1. Discover URLs from four sources: the live sitemap index and every child sitemap (Rank Math/Yoast split by type), a polite crawl of internal links, the WXR (slugs and permalinks), and *probes* of standard WordPress addresses (feeds, author and date archives, pagination).
2. Request every URL with a plain `GET`/`HEAD`: sequential, ~0.5 s apart, a generic user agent (no personal details), no logins, no forms, no `wp-admin`.
3. Record each URL's status, redirect target (one hop), H1, canonical, robots (header and meta), comment count (**counts only**, from the WXR), and `source` (`sitemap;crawl;wxr;probe`).
4. Exclude drafts, private items and anything not public.
5. Image URLs from the sitemap go to a separate `docs/url-inventory-images.csv`.

Columns of `docs/url-inventory.csv` (keep exactly; scripts depend on them):

```
old_url,type,source,http_status,redirect_target,title,meta_description,h1,canonical,robots,comment_count,gsc_clicks,gsc_impressions,new_url,action
```

**Edge cases the reference crawl hit (handle them):**

- Pagination that "works" forever: `/blog/page/39/` returned 200 with repeated or empty content. Stop at the last page that lists new items and drop the fakes (72 URLs were removed).
- Query-string template URLs (`/?liquid-header=…`) return the home page; keep them in the inventory with a note.
- Feeds (`/feed/`, `/{slug}/feed/`, category feeds): 70+ URLs; include them.
- Date archives (49 URLs) redirect to the home page; include them.
- `http://` image URLs that redirect to `https://`: record both.
- Child sitemaps added after the first pass (7 extra rows): the completeness check below catches them.

**Done when (run it, do not eyeball it):** a script re-downloads the sitemaps and diffs against the CSV. Reference result: 154 sitemap page URLs, 0 missing; no duplicate rows; no emails or IPv4 addresses in either CSV; no draft slugs present as WXR-only rows.

### Step 4.3 Capture the exact SEO metadata **[PROVEN]**

For every HTML page with status 200, fetch it and record the exact `<title>` and meta description (decoded, empty if absent), plus canonical, H1, robots, `og:title/description/image/type`, `twitter:card`, `article:published_time/modified_time`, and the list of JSON-LD `@type`s.

Outputs: `docs/seo-metadata.json` (keyed by URL path) and the `title`/`meta_description` columns of the inventory.

**Done when:** every eligible row has a title; 5 random pages re-fetched match; only listing/archive pages lack a description (reference: 36 of 197 had none, all archives). Note duplicate titles (pagination) and generic descriptions ("Client" on 16 case studies) for the owner; **do not fix them silently**.

> Capture this **before** anything on the old site changes. It is the baseline for the SEO parity check in Section 10.

### Step 4.4 Probe WordPress's own redirect behaviour **[PROVEN]**

WordPress redirects many addresses that never appear in a sitemap. If you skip this step, Google's old links 404 after launch. The first independent review of the reference project found a whole class of these missing. For each inventory slug (and a few fixed paths), request these variants on the **live** site and record the chain:

| Variant | Example | What live did (reference) |
|---|---|---|
| Slash-less form of every redirected and kept URL | `/contact`, `/blog`, `/feed` | 301 to the slash form |
| Short prefix guesses | `/about/`, `/expertise/`, `/case-studies/`, `/bck/` | 301 to the long page (WordPress guesses from a slug prefix) |
| Old slugs from the export (`_wp_old_slug` post meta) | `/p5647335/` | 301 to the current slug (published content only) |
| Blog-prefixed posts | `/blog/{slug}/` | 301 or 200 |
| Comment pages | `/{slug}/comment-page-1/` | 301 |
| Page-number suffix | `/{slug}/2/` | 301 |
| Home pagination | `/page/2/` | 200, canonical `/` |
| Core sitemap | `/wp-sitemap.xml` | 301 |
| Resized images in the live HTML (`srcset`) | `…-1250x650.jpg` | 200 (WordPress size variants) |
| Query IDs | `/?p=123`, `/?page_id=5` | 301 on WP (cannot be matched by path-only rules) |
| Uppercase | `/BLOG/` | 200 |

Write the result to `docs/extra-redirects.csv` with the live chain (columns: `old_path,new_path,group,live_chain,live_url`). Reference outcome: **777** extra rules (165 slash-less forms of redirect sources, 148 of kept pages, 106 `/blog/{slug}`, 135 `comment-page-1`, 135 `/2/`, 40 short URLs, 26 pagination, 16 feeds, 4 old slugs, 2 sitemaps). Mirror what live does; do not invent redirects for addresses live 404s (4 old case-study slugs redirected to a 404 on live and stayed 404).

### Step 4.5 Decide each URL's fate **[PROVEN]** (agent: `architect`; owner approves G1)

Write `docs/url-decisions.md` with: the rules table (one line per rule with the row count), the **pages that must be built** (e.g. the category archives, the RSS feed), the decisions to revisit with Search Console data, and constraints for the redirect implementation. Default rules that worked:

| Rule | Result |
|---|---|
| Home, pages, posts, articles, case studies | keep, same URL |
| Taxonomy archives that are indexable, in the sitemap and linked | keep **and build** (small set) |
| Pagination (`/page/N/`) | 301 to the first page (its canonical already points there) |
| Date and author archives | 301 to `/` or the blog (what live did) |
| Feeds | 301 to the new `/rss.xml`; per-entry comment feeds → the entry |
| Old sitemaps | 301 to the new sitemap index |
| Page removed by the owner (e.g. "Ask Me Anything") | 301 to the nearest page (contact), including its feed |
| Images | **keep the same URLs** (copy files to the old paths) |
| `?p=` IDs | cannot be matched by path; serve the home page (document it) |
| 410 Gone | avoid unless the owner wants it: the acceptance criterion is "200 or 301 → 200". **EmDash can send 410**, so you may use it later |

With no Search Console data, choose the option that is safest for rankings and easiest to change, mark the decisions **provisional**, and list exactly which rows would change with traffic data. Fill `new_url` and `action` in the inventory. Get the owner's written approval (G1).

**Done when:** every row has an action; every 301 target is a URL that will return 200 on the new site (or is in the must-build list); no redirect chains or loops (a verify script checks all three).

### Step 4.6 Phase 1 gate

Copy the reference check scripts (Appendix C): inventory completeness, `seo-metadata.json`, decisions verification. Run them. The Phase 1 outputs are the files in `docs/`: `url-inventory.csv`, `url-inventory-images.csv`, `seo-metadata.json`, `extra-redirects.csv`, `url-decisions.md`.


---

## 5. Phase 2: Design reference, product brief and layout plans (CMS-independent)

**Everything in this phase is unchanged by EmDash and Dokploy.** It is the work that made the rebuild look and feel like the old site. Do it fully before building templates.

### Step 5.1 Extract the current brand into a reference **[PROVEN]**

**Do** (agent: `builder` gathers, `architect` consolidates):

1. **Screenshots** of every template at **1440, 834 and 390 px** into `docs/reference/screenshots/<page>-<desktop|tablet|mobile>.webp` (home, about, expertise, case-studies index and single, blog index and single, article index and single, contact, feedback, requirement). Pitfall: a horizontally scrolling slider made one desktop capture 6355 px wide; the visible page is only the left 1440 px. Crop to the viewport width when you compare.
2. **Computed styles** from the live pages via a script (fonts, sizes, colours, spacing, radii, shadows, hover states) into `docs/reference/computed-styles.json`.
3. **The Elementor Kit export** (Site Settings → global colours and fonts) for exact values. Note that the kit's globals may differ from the live pages (the reference kit said DM Sans for headings; the live headings used DM Serif Display). **Follow the live pages.**
4. **Assets**: logo (all variants, including hover), favicon, `Arrow.svg`, hero images, fonts into `docs/reference/assets/`.
5. A Firecrawl-style branding extraction can seed the token list, but treat it as an estimate.

Write `docs/current-site-design.md` with these sections (the reference doc had exactly these):

1. Overall character (one paragraph)
2. Colour (token, value, where used, source) · 3. Typography table (role, family, size/line-height, weight, extras, source) · 4. Layout and spacing (container width, breakpoints, header, section rhythm, grids)
5. Components (buttons, accordion, cards, forms, footer, slider…) · 6. Imagery and graphics · 7. **Motion** (Step 5.8) · 8. Known quirks: **preserve** vs **fix** · 9. URL patterns observed · 10. Open details

Mark every value **exact** (kit or computed CSS) or **estimate** (measured from screenshots). Fonts: self-host with `@fontsource/<family>` (no Google Fonts requests).

### Step 5.2 Let the owner *see* the reference (gate G2) **[PROVEN, learned the hard way]**

The owner was asked to confirm an `.md` file and a folder of screenshots and could not. The fix that worked: a single local HTML page with a page selector, device buttons (1440/834/390), the **saved screenshot on the left and the live site in an `<iframe>` on the right**, scaled by CSS transform to the same device width, plus colour swatches and font specimens (fonts loaded from `node_modules/@fontsource/...`). It only works if the live site allows framing (check `X-Frame-Options` and CSP `frame-ancestors` first). Delete the page afterwards; keep the screenshots.

**Done when:** the owner replies "matches" (record the date in the plan).

### Step 5.3 Product brief: `PRODUCT.md` (gate G3) **[PROVEN]** (agent: `architect`)

Run `/impeccable init` guidance without the usual interview: draft from the PRD, the design reference, the plan and the live home content. Mark anything unsupported as an **(assumption)**. Required content: platform, users, product purpose and success measures, positioning, capabilities and constraints, **brand commitments**, evidence on hand, principles, accessibility, open questions.

**Brand commitments that did the most work in the reference project:**

> Recreate the current look and feel; do not restyle. The only allowed changes are for accessibility, performance, responsive layout and consistency; anything else needs the owner's approval first. Keep the name, logo, photos, voice and the quirks listed in the design reference. Copy is the owner's: agents flag typos and outdated lines but do not rewrite them. Do not invent clients, results, numbers or testimonials.

Give the owner **at most four open questions**, each with a recommendation. Reference examples: (1) keep the headline's positioning for launch; (2) the PRD lists sections the old home page does not have: match the old page, do not add; (3) typos: fix spelling only, from an approved list; (4) is the experience list current?

After approval, replace the open questions with a **Content Decisions** block, for example: *"Keep everything as is, except spelling corrections. Do not change phrasing, grammar or voice."* The owner may later widen it ("also fix 'Im' → 'I'm'"); append, do not rewrite history.

### Step 5.4 Impeccable usage rules **[PROVEN]**

- Allowed to match the reference: `typeset`, `layout`. Allowed to finish: `clarify`, `adapt`, `harden`, `optimize`, `polish`, `audit`, `critique` (findings only; anything that changes the look needs approval).
- **Do not use** `bolder`, `quieter`, `colorize`, `delight`, `overdrive`: they change the look.
- `PRODUCT.md`, `DESIGN.md` and `.impeccable/config.json` are committed; the hook cache (`.impeccable/hook.cache.json`) is not.
- The design hook flags files while you edit. For a *confident false positive* (e.g. cached copies of the old WordPress pages in `migration/raw/`), add the narrowest ignore: `impeccable hooks ignore-value <rule> "*" --file <path> --reason "..."` and disclose it. Never add `ignore-file`/`ignore-rule` without the owner.
- `npx impeccable detect src/` and `npx impeccable detect <preview-url>` are the automated checks (rendered checks need the URL).

### Step 5.5 Layout plan per template group (gate G4) **[PROVEN]** (agent: `architect`)

For each group (header + footer + home first; then content templates; then pages) write `docs/shape-<group>.md`. The structure that worked (12 sections):

1. Brief · 2. Page order · 3. Header and side rails · 4. Home sections (one sub-section each: layout at desktop/tablet/mobile, interaction and accessibility behaviour, content source) · 5. Footer · 6. **Content and CMS** (which fields editors can change, what schema/config that needs) · 7. Images (already in repo vs to download, with URL and size; do not download in the plan) · 8. **Spelling corrections** (exact "current → corrected, where"; borderline items listed separately and left unchanged) · 9. **Visible differences from the live site (complete list)** · 10. Build notes · 11. **Done when** (verifiable checks) · 12. Open questions for the owner (≤3, each with a recommendation).

Give the owner **bullets of what visitors will see**, not the document. Append the owner's answers as an "Approved decisions" section at the end of the plan, dated.

**Order that worked:** *home page first* (header, footer, home), so the owner sees the design on a preview early; then content templates; then the remaining pages. A task is ticked only when its whole scope is done; record partial work as notes.

### Step 5.6 Motion and interaction inventory (do this BEFORE building templates) **[PROVEN]**

The owner rejected the first build as "no fluidity, no sleekness; hover effects gone; side links no longer turn white on dark; a blue ring on cards". Screenshots cannot capture feel. The corrective method (use it from the start):

1. **Measure the live site in a real Chrome** driven over the DevTools protocol with real mouse moves, wheel scrolling and clicks; also read the theme's CSS/JS (the reference theme used GSAP and Flickity) and data attributes. Check Home, listing, single post, case study, about, expertise, contact at desktop and mobile. Headless Chrome may not run some theme animations: say how reliable each observation is.
2. Record one table row per effect: *what moves · distance · duration · easing · stagger · trigger · live value vs rebuilt value · restored yes/partly/no · how verified*. Store it in the design doc (section 7).
3. Typical inventory (reference): split-line heading reveals (65 px up, 1.6 s, 120 ms stagger), paragraph line reveals, image wipe (white bar 0.5 s, photo scale 0.9→1 in 0.8 s), parallax photo and arrows, portrait tilt, custom cursor dot with "Explore"/"Drag" discs, slider drag with glide, nav link colour fade, logo hover wipe (reversed logo, clip-path 0.65 s), header/solid-button lift, blog card image zoom, case card lift with veil and arrow, accordion height animation (0.35 s), mobile menu slide (≈0.45 s), contact popup fade, **header "Send message" curtain reveal** (top-to-bottom clip), load-more loading state.
4. **Rebuild with CSS and ~3 KB (gzipped) of vanilla JS.** No animation library unless matching genuinely needs it. Rules: everything works without JavaScript (nothing stays hidden if scripts fail); honour `prefers-reduced-motion`; use `transform`/`opacity` only; cursor and tilt only on `(hover: hover) and (pointer: fine)`; no keyboard-scroll hijacking.
5. **Side rails:** each rail item turns white **individually** when the area behind it is dark (footer, "Let's talk", dark process block, post covers). Scan at 100 px steps on every template to confirm.
6. **Focus rings:** the blue ring on cards came from `:focus-within`, which also fires after a mouse click and persists on Back. Use `:has(a:focus-visible)` for cards; mouse and touch users never see a ring; keyboard users get a clearly visible ring in the site's colours (ink on light, white on dark). Do not remove focus indication (WCAG 2.1 AA).
7. **Expect a second feedback round** after the owner uses the build with a mouse: button text letter-spacing broken by the letter-roll split, a scroll indicator moving the wrong way, a sticky image column on Expertise (`position: sticky; top: 90px` from 768 px up), skeleton-loading expectations, a centred caption rule leaking into the testimonial slider. Reserve time for it and keep the measured table as the reference.

---

## 6. Phase 3: EmDash foundation, spike and content model **[ADAPTED]**

This phase replaces the reference project's "Astro project + Sveltia + Cloudflare deploy" foundation. **Do the spike first.** Everything labelled [VERIFY] in Section 1 is answered here, cheaply, before you invest in migration.

### Step 6.0 The spike (1–2 days, throwaway repo) **[VERIFY]**

Prove each row with evidence (paste the command output into `docs/spike-results.md`). If a row fails, apply the fallback.

| # | Question | How to prove it | Fallback |
|---|---|---|---|
| S1 | EmDash runs on your Astro version | `npm create emdash@latest` (Node target, Starter template), `npm run dev`, finish the setup wizard, publish an edit | Use the Astro version the EmDash docs list |
| S2 | WordPress import quality | Import a ~20-entry slice of your real WXR through **Import** in the admin; inspect posts with galleries, captions, embeds, code, and an Elementor page | Plan custom conversion (Step 7.3 route B) |
| S3 | Portable Text rendering matches your design | Render an imported post with `<PortableText>`; map blocks (figure/caption, gallery, embed, code, tables) to your components | Custom block components, or store trusted HTML blocks |
| S4 | SEO panel + exact `<title>` | Set the SEO panel fields on one entry; render the page; compare `<title>`/description/canonical/OG with your inventory | Render the head yourself from SEO fields |
| S5 | Redirects | Add redirect rules (UI and seed); test 301, 410, a catch-all, and an exact file path rule; check the 404 log | Traefik regex redirects for the rest |
| S6 | Trailing-slash behaviour | Request a page with and without `/` under `astro preview`/the container | Middleware 301 (Section 10.4) |
| S7 | Search | `emdash` search enabled on a collection; hit `/_emdash/api/search?q=…`; run the FTS5 probe **inside your final Docker image** | Different base image (Debian vs Alpine), or a search plugin |
| S8 | Comments | Enable `commentsEnabled` on a collection; submit, moderate, publish, delete; test spam handling and rate limits; test the WP comment import | Keep a small custom comment service (reference design in Appendix E) |
| S9 | Auth | GitHub login: OAuth app callback `https://{{SITE}}/_emdash/api/auth/oauth/github/callback`; passkey registration on the real domain | Passkeys only |
| S10 | Container + Dokploy | Build the Dockerfile (Section 11.2), deploy to Dokploy with a named volume, restart, redeploy, confirm data persists, run a volume backup and a restore | Adjust image, volume mount, update order |
| S11 | Performance | `lighthouse` mobile on a cached route (home, a post) in the deployed container | Add route caching rules, CDN (Section 13.6) |

### Step 6.1 Scaffold **[ADAPTED]**

Two ways; pick by whether you have an existing Astro codebase:

**A. New project (recommended for a fresh rebuild).**

```powershell
node --version                      # EmDash docs: 22.23.4 or later (Astro 7.4+)
npm create emdash@latest            # name, Deploy target: Node.js, Template: Starter, install: yes
```

The scaffolder writes a generated `EMDASH_ENCRYPTION_KEY` to a gitignored `.env`. Then `npm run dev` and open `http://localhost:4321/_emdash/admin/`: the wizard asks for the site title, your email, and registers a **passkey**.

**B. Add EmDash to an existing Astro project.**

```powershell
npm install emdash @astrojs/node @astrojs/react react react-dom
npx emdash secrets generate --write .env       # confirm .env is gitignored; back the key up
```

`astro.config.mjs` (keep your other integrations; React is required for the admin even if the public site has none):

```js
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import emdash, { local } from "emdash/astro";
import { sqlite } from "emdash/db";
import { github } from "emdash/auth/providers/github";

export default defineConfig({
  site: "https://{{SITE}}",
  trailingSlash: "always",                 // old WordPress URLs end in "/" [VERIFY behaviour, S6]
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [
    react(),
    emdash({
      siteUrl: process.env.EMDASH_SITE_URL, // required behind Traefik (TLS terminates at the proxy)
      database: sqlite({ url: `file:${process.env.DATABASE_PATH ?? "./data/emdash.db"}` }),
      storage: local({ directory: "./data/uploads", baseUrl: "/_emdash/api/media/file" }),
      authProviders: [github()],
      maxUploadSize: 100 * 1024 * 1024,     // WordPress attachments over 50 MB fail the media step otherwise
    }),
  ],
});
```

`src/live.config.ts` connects EmDash to Astro's live collections:

```ts
import { defineLiveCollection } from "astro:content";
import { emdashLoader } from "emdash/runtime";
export const collections = { _emdash: defineLiveCollection({ loader: emdashLoader() }) };
```

(Keep `src/content.config.ts` only for any file-based collections you still need.)

### Step 6.2 Model the content **[ADAPTED]**

Map the reference project's collections to EmDash collections. The reference schema fields are your checklist.

| Reference collection | URL (must match old) | EmDash collection | Key fields (reference) |
|---|---|---|---|
| `blog` | `/{slug}/` | `posts`, `urlPattern: "/{slug}"` | title, description, slug, publish/updated dates, `categories[]`, `heroImage`+`heroAlt`, `ogImage`, body |
| `articles` | `/articles/{slug}/` | `articles`, `urlPattern: "/articles/{slug}"` | + `featuredImage`+alt, `categories[]` |
| `caseStudies` | `/portfolio/{slug}/` | `case_studies`, `urlPattern: "/portfolio/{slug}"` | + client, projectDate, categories, task, projectUrl, thumbnail+alt, `cardTitle`, label, heroImage |
| `pages` | long SEO slugs `/{slug}/` | `pages`, `urlPattern: "/{slug}"` | tagline, noindex |
| Home, Expertise (singletons with structured sections) | `/`, long slug | a collection with one entry each (or fields on `pages`) | lists for experience, services, talks, testimonials **[VERIFY list/JSON field types]** |
| `settings/site.json` | — | EmDash **site settings** (title, tagline, social, menus) plus a small `settings` collection for custom values (GA4 ID, Web3Forms key, phone, email, WhatsApp) **[VERIFY how custom settings are declared]** | |

Seed file sketch (`seed/seed.json`; collection and field properties from the EmDash seed reference; field types shown are the ones the docs demonstrate: `string`, `text`, `portableText`, `image`; check *Field Types* for dates, booleans, JSON, references):

```json
{
  "version": "1",
  "collections": [
    {
      "slug": "posts", "label": "Posts", "labelSingular": "Post",
      "urlPattern": "/{slug}",
      "supports": ["drafts", "revisions", "preview", "search", "seo"],
      "commentsEnabled": true,
      "titleField": "title",
      "fields": [
        { "slug": "title", "label": "Title", "type": "string", "required": true },
        { "slug": "excerpt", "label": "Excerpt", "type": "text" },
        { "slug": "content", "label": "Content", "type": "portableText" },
        { "slug": "featured_image", "label": "Cover image", "type": "image" },
        { "slug": "hero_alt", "label": "Cover image alt text", "type": "string" }
      ]
    }
  ],
  "redirects": [
    { "source": "/ask-me-anything", "destination": "/contact-jyothis-wordpress-developer-kerala/", "type": 301, "enabled": true, "groupName": "launch" }
  ]
}
```

Rules that carry over from the reference:

- **Slugs must equal the old slugs.** `urlPattern` mirrors the WordPress permalink structure; the SEO panel gets the live title/description **exactly** (Step 7.5).
- **Taxonomies**: define `category` (posts), `department` (articles), `portfolio_category` (case studies) in the seed; archives you decided to keep (Section 4.5) become routes.
- **Drafts** import as drafts; the importer maps WordPress `pending`/`private`/`future`-past to `draft`; review each before publishing. Password-protected posts import as drafts.
- **Slugs and collection slugs are permanent** (EmDash offers no rename). Choose them once.
- Evolving a deployed model later: read EmDash's *Evolving a deployed site* page first.
- Generate types: dev writes `emdash-env.d.ts` automatically; for remote workflows `npx emdash types`.

### Step 6.3 Read content in templates **[ADAPTED]**

Before (reference, Astro content collections):

```astro
const posts = await getCollection('blog', (p) => !p.data.draft);
const { Content } = await render(entry);           // Markdown → HTML
```

After (EmDash):

```astro
---
import { getEmDashCollection, getEmDashEntry, decodeSlug } from "emdash";
import { PortableText } from "emdash/ui";

const { entries: posts, cacheHint } = await getEmDashCollection("posts", {
  orderBy: { published_at: "desc" },
});
if (Astro.cache?.enabled) Astro.cache.set(cacheHint);   // tags so a publish invalidates this page
---
{posts.map((p) => <li><a href={`/${p.id}/`}>{p.data.title}</a></li>)}
```

Single entry: `const { entry, error, cacheHint } = await getEmDashEntry("posts", slug)`; `entry.id` is the route identifier (normally the slug). Render rich text with `<PortableText value={entry.data.content} />` and register custom components for galleries, figure captions, embeds and code blocks (Portable Text components).

**Routing** (reference: one catch-all `[...path].astro` served posts and pages at `/{slug}/`): keep that, resolving the path to posts, then pages, then 404 (`Astro.rewrite("/404")`). EmDash exposes `resolveEmDashPath()` for this **[VERIFY signature]**.

### Step 6.4 Head, SEO and sitemap **[ADAPTED]**

- Enable `seo` on every public collection; render `<EmDashHead page={page} />` in the layout. It outputs description, robots (for hidden entries), canonical, Open Graph, Twitter, article times, and JSON-LD (`BlogPosting` or `WebSite`). It does **not** render `<title>`: render it yourself.
- **Match the old title exactly.** The old `<title>` values are in `docs/seo-metadata.json`; store each in the entry's SEO Title and render `{seo.title}` without appending the site name (EmDash can add a separator and site name; set the separator or bypass `getSeoMeta` for titles).
- EmDash serves `/sitemap.xml` (index) and `/sitemap-{collection}.xml`, and `/robots.txt` (disallows `/_emdash/`). Old sitemap URLs (`/sitemap_index.xml`, child sitemaps, `/wp-sitemap.xml`) get 301s to `/sitemap.xml`.
- **Staging flag:** a site created with the wizard starts in *staging* (`noindex, nofollow` on every page). Switch **Settings → General → Go live** only at launch (Section 13). This replaces the reference project's `X-Robots-Tag` rule for preview hosts.
- Set **Settings → General → Site URL** (or `EMDASH_SITE_URL`) so sitemap, robots, JSON-LD and OAuth use the public origin. Behind Traefik this is mandatory.

### Step 6.5 Auth and roles **[ADAPTED]**

- Passkeys by default. GitHub, Google, Microsoft providers are built in. For GitHub: create an OAuth app with callback `https://{{SITE}}/_emdash/api/auth/oauth/github/callback`, then set `EMDASH_OAUTH_GITHUB_CLIENT_ID` and `EMDASH_OAUTH_GITHUB_CLIENT_SECRET` in Dokploy.
- **Start sign-in from the exact `siteUrl` host.** A sign-in started on `www.` or on a staging hostname fails with "OAuth session expired or invalid".
- Passkeys are bound to the domain: register them on the **production** domain; staging has its own accounts.
- Magic-link login needs an email provider (EmDash *Email Setup*). The first user becomes Admin; invite others with roles. Disable users when people leave.
- This replaces: the custom OAuth Worker, its secrets, and Cloudflare Access.

### Step 6.6 Search **[ADAPTED] [VERIFY]**

EmDash's built-in search needs SQLite/libSQL with FTS5. It depends on how Node was compiled. Test **inside your image**:

```bash
node --input-type=module -e 'import { DatabaseSync } from "node:sqlite"; const db = new DatabaseSync(":memory:"); db.exec("CREATE VIRTUAL TABLE probe USING fts5(x)"); db.close(); console.log("FTS5 available");'
```

If it prints `no such module: fts5`, change the base image. Enable `search` on the collections and mark searchable fields; style the results page in your design. Restrict results to posts, articles and case studies. (The reference used Pagefind with `data-pagefind-body`; that does not apply to DB-backed pages.)

### Step 6.7 Phase 3 gate

**Done when:** spike results recorded with answers to S1–S11; the real project scaffolded; seed applied locally; one entry of each collection renders at its old URL with the exact old `<title>`; GitHub login works on the staging domain; Dockerfile builds. Update PRD §11 (architecture) and the decision log.


---

## 7. Phase 4: Content migration into EmDash **[ADAPTED]**

**Goal:** every published item from WordPress exists in EmDash at its old URL, with its exact old title and description, its images, and its text unchanged, and you can prove it with numbers.

**Principles (all proven in the reference project):**

1. Published items only. Drafts and private items stay behind (decide separately whether the owner wants them imported as drafts).
2. **Body text is not rewritten.** Fix nothing silently; list suspected spelling mistakes in a review file for the owner (`docs/spelling-review.txt`).
3. **Titles and descriptions come from the live pages** (`docs/seo-metadata.json`), not from the export.
4. **No personal data in the repo, in reports, or sent to external services.** Commenters' emails, IPs and websites never leave `migration/raw/`.
5. The pipeline is **re-runnable and idempotent**, and you take a database backup before any re-run (in the reference, re-running the converter overwrote later CMS edits).
6. Every claim is a script result with a number.

### Step 7.1 Choose the route (decision from spike S2)

| Route | What it is | Strengths | Weaknesses | Use for |
|---|---|---|---|---|
| **A. EmDash WordPress importer** | Admin → **Import** (`/_emdash/admin/import/wordpress`) from a WXR file, or the **EmDash Exporter** WordPress plugin | Official; imports posts, pages, custom post types, taxonomies, menus, reusable blocks (as sections), authors/bylines, media (copy + URL rewrite), and with exporter ≥ 1.2.0 also comments, logo, favicon, site settings and Rank Math/Yoast SEO fields | Gutenberg/Classic converted to Portable Text; page-builder, shortcode and plugin blocks need inspection; media must be publicly reachable; 50 MB default attachment limit | Posts, pages, articles built with the block/classic editor |
| **B. Scripted pipeline from the rendered live pages** | The reference project's scripts: fetch each live page, take the content area, convert, download media, verify against the live text | Exact text fidelity for **Elementor-built** content (all 82 case studies); you control every rule; measurable | You maintain the converter; HTML → Portable Text (or trusted HTML blocks) is your job **[VERIFY]** | Elementor/page-builder content (case studies, home, expertise) |
| **Hybrid** | A for posts/articles/pages, B for page-builder types | Best of both | Two verification paths | Default recommendation |

### Step 7.2 Route A, operator procedure **[ADAPTED]**

Prepare: a **backup** of the WordPress DB and `wp-content/uploads`; an EmDash site with storage configured and `maxUploadSize` raised; an EmDash admin account (needs `import:execute`); record permalinks, canonical origin, redirects, menus, post types, taxonomies and plugin-owned fields.

1. WordPress → **Tools → Export → All content** (WXR). Or install the EmDash Exporter plugin, **Tools → EmDash Migration** → generate a migration key (needed for comments, menus, logo, favicon, SEO fields).
2. EmDash admin → **Import**: upload WXR / paste key / enter URL. Review the analysis per post type: states *Ready / New collection / Add fields / Incompatible*. Map `post→posts`, `page→pages`, custom types to your collections (`liquid-portfolio→case_studies`, `articles→articles`). Existing fields with different types block the mapping: reconcile under **Content Types**.
3. Map authors (unmapped authors become guest bylines). Choose menus (and, for the exporter, site identity and SEO values).
4. **Execute**. EmDash creates missing collections/fields first, then entries. Re-runs with *skip existing* match by **collection + slug + locale**; a changed slug creates a duplicate.
5. **Media step**: EmDash downloads attachments from the *public* origin, dedupes by SHA-1, stores via the storage adapter, rewrites matching URLs. Attachments over `maxUploadSize` are listed as failures: raise the limit, deploy, re-run. Behind Cloudflare bot protection, skip the exporter requests for the duration (docs give the WAF rule).
6. **Verify before cutover** (Step 7.8). Keep the WordPress site and the backup until production has run successfully and rollback is no longer needed.

Known conversions: `publish→published`; `draft/pending/private→draft`; scheduled posts keep dates; server-rendered blocks (e.g. Latest Posts) import as empty HTML blocks (rebuild or remove); `wp_block` entries become sections; WXR does not copy arbitrary custom meta (the exporter can, incl. ACF). Check **dates** of imported drafts before publishing (old save dates backdate the permalink date).

### Step 7.3 Route B, scripted pipeline **[PROVEN process, ADAPTED target]**

Copy the reference scripts (Appendix C) and change only the output stage. Numbered so they run in order and can be re-run:

| Script | Input → Output |
|---|---|
| `1-fetch-pages.mjs` | inventory rows of type post/article/case-study → cached rendered pages in `migration/raw/live/` (polite, one at a time, skips cached) |
| `2-convert.mjs` | cached pages + WXR metadata + `seo-metadata.json` → one record per item (reference: Markdown files via cheerio + turndown). **Change:** emit an EmDash payload (below) and a media download list `migration/raw/assets.json` |
| `3-download-media.mjs` | download list → files (one good original per image; downscale only if the set would exceed ~400 MB) + `docs/image-map.csv` |
| `4-verify.mjs` | after build → checks (Step 7.8). Needs the cached live pages; keep `migration/raw/live/` until launch |
| **new** `5-load-emdash.mjs` | records + media → EmDash via **CLI** (`emdash login`, then `emdash content create <collection> …`, `emdash media upload <file>`) or the **REST API** with a token. Upsert by slug; idempotent; dry-run flag; refuses to run without a fresh DB backup marker |

Conversion rules that mattered (from the reference):

- Take only the **content area** of the rendered page. Remove Elementor wrappers and shortcodes; keep headings, lists, galleries **with captions**, embeds, code blocks and internal links; rewrite internal links to current URLs (`/contact/` → the long contact URL, `/articles/` → `/article/`).
- Titles/descriptions/dates/categories from the metadata sources, not from the HTML.
- Keep `+05:30`-style time zones in dates; render in the site's zone.
- **Rich text target** **[VERIFY]**: convert HTML → Portable Text with the standard converter (`@portabletext/block-tools` `htmlToBlocks`) plus custom block types for gallery/figure/embed/code; or store the cleaned HTML in a trusted block you render with a sanitiser. Decide in spike S3 and record it.
- Embeds: YouTube via the no-cookie domain, lazy and titled; Spotify lazy and titled; social-media embeds that need third-party scripts become a quote with one link (privacy and CSP).
- Remove link-only "open the full-size image" anchors and empty links.
- Do not auto-correct smart punctuation (the reference disabled Astro's smartypants; ensure your renderer does not change the owner's text).

### Step 7.4 Images and media **[PROVEN process]**

1. Download from the owner's own site, politely. Prefer **one good-sized original** over WordPress's resized copies. Reference: 313 images, 58.9 MB, no downscaling; one 13.2 MB video.
2. Store in EmDash media (local volume or S3). Names: URL-safe, lowercase, no spaces.
3. **Alt text**: WordPress alt, else caption, else generic factual text, **flagged**. Reference: 41 from WordPress, 55 from captions, 304 generic (listed for the owner to improve). Never leave `alt` missing.
4. Record every old URL → new asset in `docs/image-map.csv` (`old_url,new_asset`) for the "keep old image URLs" step (Section 10.5). Include page-only images (logo, arrows, About/Expertise images).
5. Media that is already broken on the old site (reference: 1 image, 3 videos) stays missing; list it, keep captions, and leave an HTML comment.
6. External images: keep as links and report.

### Step 7.5 Exact SEO fields **[ADAPTED]**

For each entry set the **SEO panel**: SEO Title = the old `<title>`; Meta Description = the old description (empty where live had none); Canonical (only if the old one differed from self); OG image; "hide from search" only where live had `noindex`. Via Route A + exporter the Rank Math/Yoast values can be copied into SEO fields **[VERIFY]**; otherwise set them in `5-load-emdash.mjs`.

**Gate:** `verify:seo` (Section 10.7) must show **0 unexplained** differences in title, description, canonical, robots, OG, article times and JSON-LD types across all pages.

### Step 7.6 Comments, menus, taxonomies, redirects **[ADAPTED] [VERIFY]**

- **Comments:** import only *approved, real* comments (skip pingbacks/trackbacks; reference export: 1 real, 1 pingback, 2 trashed trackbacks). Never read commenters' email, IP, website or browser into the repo or into reports; anonymise names that contain an email address. Route A with exporter ≥ 1.2.0 imports comments; verify fidelity, threads and the count equals the inventory's `comment_count`. After import, check that public pages never expose commenters' emails.
- **Menus:** the importer builds them from WordPress menus; rebuild the header/footer menus to the *approved* structure (e.g. remove a page the owner dropped; the phone menu may differ from the old "all pages" list; record the owner's choice).
- **Taxonomies:** categories and any custom taxonomies; keep slugs equal to the old term slugs (needed for kept archives).
- **Redirects:** load the decisions from Section 4.5 into EmDash (Section 10.3).

### Step 7.7 What did not convert faithfully in the reference (expect similar) **[PROVEN]**

Media already 404 on the old site; an Instagram embed turned into a quote with one link; tweets as plain quotes; old single-column layout tables turned into ordinary blocks; pop-up side-notes shown inline in brackets; theme "Share" and prev/next rows rebuilt in your template; three posts without a featured image. List every one for the owner **by URL**.

### Step 7.8 Verification gates (numbers from the reference project)

Run after build/deploy of the staging site (the script reads the **rendered** pages):

| Gate | Reference result |
|---|---|
| Every inventory "keep" content URL exists at the same path | 135 / 135 |
| Title and description equal `seo-metadata.json` | 135 / 135 each |
| Canonical, `noindex`, date, social image mismatches | 0 |
| Broken internal links in migrated content | 0 (2,097 link references) |
| Broken images/media | 0 (863 references) |
| Images without an `alt` attribute | 0 |
| Shortcode / Elementor / `wp-content` leftovers | 0 (+2 justified prose mentions) |
| Visible words of the live page found in the built page | 48,879 of 48,880 (the one miss was two words joined next to a side-note) |
| Pages missing more than 2% of live words | 0 |
| Pages with fewer images/embeds/links than live | listed and explained (3) |
| **Strict one-off check**: all 53 posts and articles compared character-for-character ignoring whitespace | caught 4 conversion bugs (including an accidental code block). **Save this script in the repo.** |
| Commenter emails/IPs found in the repo (scan of WXR values) | 0; drafts present as export-only rows: 0 |

**Done when:** all gates pass; the owner has the spelling-review list and the list of unfaithful items; one backup of the staging database exists.

---

## 8. Phase 5: Templates, pages and interaction **[PROVEN design/CSS, ADAPTED data layer]**

Reuse the reference approach (design tokens as CSS custom properties; plain Astro components; small vanilla JS; no UI framework). The only change is where data comes from (Section 6.3).

### Step 8.1 Work order and agents

1. **Home slice** (header, side rails, footer, home): `builder`, from the approved `shape-home.md`. Owner compares side by side (G6). *Reference: built, verified and pushed before the rest.*
2. **Content templates**: blog index, blog post, article index and article, case studies index (with filters) and single. Parallel with: `architect` doing the URL decisions and the comments design (they edit different files).
3. **Remaining pages**: expertise, about, privacy, contact, feedback, requirement, thank-you, 404, search, category archives, RSS.
4. Features (Section 9), then headers/redirects/security (Section 10), then QA (Section 12).

Run builders **one at a time on the working tree** (or in git worktrees with strict path rules); parallel agents are safe only when they touch disjoint files. In the reference run, two parallel agents (SEO capture; home build) worked because one only edited a CSV.

### Step 8.2 CSS architecture **[PROVEN]**

`tokens.css` (colours, type, container, radii, easing) → `global.css` (reset, body, fonts via `@fontsource`) → `chrome.css` (header, rails, footer, menu) → `home.css` → `content.css` → `pages.css` → `forms.css` → `comments.css` → `motion.css`. Inline nothing; no one-off styles; every value traceable to the design reference. Container `min(100% - 2rem, 1140px)`; breakpoints from the old theme (tablet ≤ 1199 px, mobile ≤ 767 px). Rails appear from 1320 px, where they no longer cover text.

### Step 8.3 Template rules that mattered **[PROVEN]**

- **Crawlability:** listings contain *real links to every entry*. "Load more" and filters are progressive enhancement over a fully linked page (reference: 12 shown at a time with JS; all 50/82 present in HTML). Archives you 301'd (pagination) must point at a page that really lists everything.
- **No-JS safety:** menu links visible, slider scrollable, accordions are native HTML, nothing hidden by default.
- **Accessibility from the start:** skip link, visible keyboard focus, `aria-expanded` on toggles, Esc closes the menu and returns focus, `prefers-reduced-motion`, 44 px tap targets where possible, ≥ 14 px text on small screens, "(required)" marks, consent boxes **unticked**.
- **Images:** responsive `srcset` with correct dimensions for *every* image including **body images** (the reference's gallery posts missed LCP until body images got `srcset`; cover quality ≈ 60 saved 30–35%). With EmDash-served media, use EmDash's image/placeholder options and your own `<img srcset>` helper for Portable Text images **[VERIFY]**.
- **Structured data:** Person, WebSite, WebPage, BreadcrumbList, Article/BlogPosting; FAQPage where the old page had it. Compare with the old JSON-LD from `seo-metadata.json`.
- **Spelling:** apply only the approved list; exact "current → corrected" pairs; leave grammar and voice alone.
- **Page-specific:** Expertise image columns are `position: sticky; top: 90px` from 768 px up (matches the old theme's sticky columns); on phones they stack.
- Unneeded features stay out: no new sections, no rewording, no restyle.

### Step 8.4 Verify each template visually **[PROVEN]**

For each template: `npm run build` (0 errors/0 warnings), then screenshots at 1440/834/390 px against `docs/reference/screenshots` and the live site, then fix visible differences. Practical points:

- Drive Chrome over the **DevTools protocol** from a Node script. The `--screenshot` flag was flaky when a page had a slow iframe. Use your own `--user-data-dir`, a free port per agent, and **kill only the processes you started**. Leftover headless Chrome processes exhausted the paging file once and froze the machine.
- Check **no horizontal overflow** at 320/390/834/1440, keyboard tab order, JavaScript off, reduced motion, console and CSP errors, `axe` (0 serious/critical).
- Test unusual real entries: long titles, no featured image, gallery-heavy post, code-heavy article, a very short case study.
- Use `getComputedStyle` and element positions for **measured** comparisons against the old site, not eyeballing.

**Done when:** each template matches the reference within the listed "visible differences" and the owner has signed off (G6).


---

## 9. Phase 6: Features (forms, comments, search, feed, analytics, privacy)

### Step 9.1 Forms (Web3Forms) **[PROVEN, host-independent]**

Native HTML forms posting to Web3Forms, rebuilt in the new design with the same fields as the old forms (reference: contact = name, email, optional phone, topic dropdown, terms checkbox; feedback; requirement).

- **Spam protection:** hidden **honeypot** field plus **hCaptcha** loaded **on first use of a form** (not on every page: an audit found loading it everywhere was the one high-priority performance/privacy issue). Two things must be built, not assumed:
  - **The challenge must open inside a popup.** A modal `<dialog>` sits in the browser's top layer, above everything. hCaptcha appends its picture challenge to the end of `<body>`, so ticking "I am human" in the popup opened the challenge *behind* it: the visitor saw nothing and got "Please complete the captcha check." (the owner found this on the live site the day after launch). Fix: give the popup's widget a container inside the dialog and set `data-challenge-container="<id>"` on the `.h-captcha` element. The loader reads this setting (it is in hCaptcha's `api.js` but was **not** in the configuration page I read, so re-test after hCaptcha changes). While the challenge is closed hCaptcha keeps an invisible frame in the container: collapse it with `.form-challenge iframe[aria-hidden="true"] { position: absolute !important; height: 0 !important; }` (the frame is styled inline, hence `!important`). Scroll the container into view when the frame loses `aria-hidden`. Full-page forms need none of this.
  - **A way out when the captcha does not load** (ad/script blockers, corporate networks). When the script fails (`onerror`) or no `[data-captcha] iframe` exists after 8 seconds, show a line with the owner's email and WhatsApp link; hide it again if the widget turns up late (`MutationObserver`); and make a blocked submit say "Your message was not sent: the captcha did not load." instead of the generic message. Test it with fake timers.
- **No key, no form:** the access key lives in a CMS setting that is **empty by default**. While empty every form is disabled, says it is not active, and shows the owner's email/phone/WhatsApp. Nothing is posted anywhere. (The access key is public by design, but still enter it through the CMS, not in chat.)
- Inline, accessible errors (`aria-live`), focus moved to the first error, "(required)" marks, consent boxes **unticked** with a link to the privacy policy.
- **Thank-you pages** (`noindex`): one per form or a shared `/thank-you/`. Back keeps what the visitor typed.
- **Contact popup**: one full-screen dialog (with topic dropdown) opened from the header button and the floating pen button; without JavaScript both buttons link to the Contact page. Proper dialog semantics, Esc to close, focus returned.
- Test locally with a **dummy key and the request intercepted** (no external call). Real delivery to the owner's inbox must be confirmed by the **owner** for all four forms (G7).
- CSP/headers must allow `api.web3forms.com` (form action/connect) and hCaptcha only on form pages.

### Step 9.2 Comments **[ADAPTED] [VERIFY]**

**Goal:** approval-first comments, no commenter email ever shown publicly, spam-resistant, importable from WordPress.

**Preferred:** EmDash built-in comments (`commentsEnabled` on `posts` and `articles`). The EmDash docs expose the collection flag, the moderation hook (`comment moderation` in the plugin lifecycle), a commenter-IP hash salt and comment import from the exporter, but **no comments guide**: prove it in spike S8 against this checklist (taken from the reference security review of the custom system; every item was a real requirement):

| # | Requirement | Test |
|---|---|---|
| 1 | **Nothing public until approved** | Submit as a visitor; confirm hidden everywhere (page, API, RSS, search) |
| 2 | Public API returns only id, parent, name, body, date: **never email**, IP hash or pending text | Inspect the response of the public comment list |
| 3 | Moderation (approve/reject/delete) requires an authenticated admin; admin routes fail closed | Request moderation endpoints logged out and with a forged cookie |
| 4 | Spam control: a challenge (Turnstile/hCaptcha) or equivalent, a honeypot, per-visitor rate limits, a cap on pending comments, duplicate detection | Burst-post; try IPv6 address rotation (limit per /64) |
| 5 | Input handling: Markdown subset, no raw HTML; links only http/https with `rel="nofollow ugc noopener"`; zero-width/bidi characters stripped **without breaking Indic scripts (ZWJ/ZWNJ) or emoji** | XSS payload set; Malayalam/Devanagari/emoji strings |
| 6 | Same-origin/CSRF checks on state changes; no permissive CORS | Cross-origin request attempts |
| 7 | IP stored only as a **salted hash**, deleted after ~30 days; retention cleanup runs without needing new comments | Inspect DB; run retention |
| 8 | Comment pages and API responses are cacheable only for approved data; admin responses `no-store` | Header check |
| 9 | Fails closed when not configured (feature flag off → form hidden, POST rejected) | Toggle off |
| 10 | The page **hides the form until enabled** and works with JavaScript errors/API down | Disable API; see page |
| 11 | WordPress import: approved, real comments only; names containing emails become "Anonymous"; idempotent | Run twice; count equals inventory |
| 12 | Email notifications optional; **never** put commenter email/IP in a notification | Read a sample |
| 13 | Privacy policy describes comments and the data kept | Read the page |

**Prove the bot protection on production, not only in tests.** After launch send three bot-style POSTs to the live comment API and expect refusals: no challenge token (reference: 400 `invalid_token`), a fake token (403 `turnstile`), and no `Origin` header (403 `origin`). Nothing may be stored. Document the **residual risk** to the owner: a person spamming by hand, or a very capable bot, can still reach the *pending* list but never the public page; with email notices off the owner must open the moderation page about weekly, and a full pending cap (reference: 200) blocks new real comments until it is cleared. Reference limits: 3 comments per 10 minutes and 10 per day per hashed IP.

If EmDash's comments fail items you need, **fallback = a small custom service** (design in Appendix E: one table, public GET/POST, admin PATCH/DELETE, Turnstile, hashed-IP rate limiting, a render-with-DOM-calls-only widget, tests for every row above). In the reference this was a Cloudflare Worker + D1; on Dokploy it would be a small Node service in the same container or a sidecar, with its own SQLite table.

### Step 9.3 Search **[ADAPTED]**

See Section 6.6. Index posts, articles and case studies only (exclude pages/listings). Provide `/search/` (`noindex`, linked from the footer, `?q=` works) in the design system, keyboard accessible, with a plain "no results" state. Known behaviours to document for the owner: fuzzy matching can return a loosely related result for nonsense queries; if the search API fails the page shows a plain error.

### Step 9.4 RSS **[PROVEN]**

`/rss.xml` for blog + articles (`@astrojs/rss`; reference: 53 items) with `<link rel="alternate" type="application/rss+xml">` in every head; old feed URLs 301 to it. Build items from `getEmDashCollection` (published only).

### Step 9.5 Sitemap and robots **[ADAPTED]**

Use EmDash's `/sitemap.xml` + `/sitemap-{collection}.xml` and `/robots.txt`. Check the sitemap equals your **indexable** set (reference: 148 URLs; excludes admin, search, thank-yous, 404) and that no `noindex` page is listed. Add the Search Console verification as a site setting (Google Verification) **or** keep the DNS TXT.

### Step 9.6 Analytics and consent **[PROVEN]**

- GA4 via a small deferred loader, **off by default** (empty measurement ID ⇒ no code on the page and no Google origins in the CSP).
- GA4 sets cookies. EU/UK visitors need consent first, and India's DPDP Act also asks for notice and consent; get the owner's decision and ideally legal advice. The reference launched with an **"ask before loading analytics"** choice and a rewritten privacy policy.
- Do not count staging/preview hosts.
- **What the reference built (4 Dec 2026), opt-in:** nothing is fetched from Google and no analytics cookie is set until the visitor accepts. A small bottom card with **Accept** and **Decline** styled identically (refusing must be as easy as agreeing) and a link to the privacy policy; the choice is kept in `localStorage` (`analytics-consent` = `yes`/`no`, wrapped in try/catch because storage can be blocked). A **"Cookie settings"** link in the footer reopens the card (withdrawing consent must be as easy as giving it). **Decline** (also after an earlier accept) deletes the `_ga`, `_gid` and `_gat*` cookies for the host and its parent domain and reloads the page, the only way to stop a script that is already running. Without JavaScript the card stays hidden and no analytics run. The banner and footer link render only when a GA4 ID is set. Tested in a simulated DOM: asks first and loads nothing, accept loads Google once, decline loads nothing and is not asked again, the footer link reopens it.
- **Tell the owner the consequence:** visitors who decline or ignore the card are not counted, so GA4 numbers will fall. Search Console is unaffected, so compare traffic trends with it, not with the old GA4 history.
- This is a new UI element on a look-and-feel-locked site: show it to the owner and get approval before launch, like any other design addition.

### Step 9.7 Privacy policy and legal pages **[PROVEN]**

Replace the WordPress default text (it contained "Suggested text:" labels and claims about logins, cookies and Gravatar that did not apply). Describe: forms (Web3Forms, hCaptcha), analytics (and the consent choice), comments (what is stored, hashed IP, retention), hosting logs (**the Dokploy/Traefik access logs contain IP addresses: say so and set log retention**), and how to contact the owner. The owner approves the text (G7). **Write every claim from the code, not from the design document, and re-check after each feature.** The reference policy shipped with two inaccuracies that a later read of the code exposed: it said clean-ups run "when new comments arrive" (they run at most hourly, also when comments are read or moderated) and it omitted stored fields (the page, the reply parent, the status and the moderation time). Rejected comments are deleted 30 days after rejection, not after submission. When the consent card was added the analytics paragraph was rewritten ("only if you accept it", where the choice is kept, "Cookie settings"). Update the policy's "last updated" date with every change and run the metadata check so the page is listed as an explained difference.

### Step 9.8 Email **[ADAPTED] [VERIFY]**

EmDash needs an email provider only for magic-link login and optional notifications (*Email Setup* guide). Prefer a transactional provider with its own **sending subdomain** (e.g. `mail.{{SITE}}`) and **never repoint the apex's MX** without checking where the owner's mailbox lives (Step 3.2). The reference owner dropped comment e-mails entirely and moderates in the admin.

---

## 10. Phase 7: Redirects, SEO parity, headers and security **[ADAPTED]**

### Step 10.1 Principles (kept from the reference redirect design) **[PROVEN]**

1. **A real page always wins.** No rule may hide a page or file that exists (test it: **[VERIFY]** that EmDash redirects cannot shadow a routed page).
2. **Fail toward redirecting.** A broken database or admin must never turn an old URL into a 404.
3. **The owner can edit redirects without a deploy** (EmDash Redirects admin) and **data is never trapped** (export to CSV, keep `docs/redirects.csv` as the repo snapshot).
4. Mirror what the old site did; never invent a redirect for an address the old site 404'd.
5. Every URL decision is traceable to `docs/url-decisions.md`.

### Step 10.2 Where each kind of redirect lives **[ADAPTED]**

| Kind | Where | Notes |
|---|---|---|
| Per-URL old → new path (≈955 rules in the reference) | **EmDash Redirects** (seed `redirects[]` and/or admin; `301`/`302`/`307`/`308`; `410`/`451` available; named `[slug]` and catch-all `[...path]` segments) | Paths ending in a file extension match **exact** rules only. Source and destination must be local paths starting with one `/`. |
| Slug changes after launch | EmDash creates the 301 automatically and collapses chains | Deleting an entry does **not** create one: add it by hand |
| `http→https`, `www→apex` | **Traefik** via Dokploy (domain HTTPS toggle; *Advanced → Redirects*, preset www→non-www) | Create the `www` domain too, so its certificate exists (the reference's `www` had a broken certificate) |
| Trailing-slash normalisation (`/contact` → `/contact/`) | Astro middleware (below) or Traefik `redirectregex` | WordPress did this for every address; the reference needed 313 explicit rules for it on Cloudflare |
| Old image URLs `/wp-content/uploads/…` | **Keep the same URL** (Step 10.5) | No redirect hop |
| `?p=123`, `?page_id=…` | Middleware map from WordPress ID → URL (build it from the WXR) **or** leave serving the home page | Path-only rule engines cannot match query strings. Decide with Search Console |

### Step 10.3 Load the decisions into EmDash **[ADAPTED]**

Source of truth in the repo (kept from the reference): `docs/redirects.csv` with columns `source,target,status,group,notes,origin`, generated from `url-inventory.csv` + `extra-redirects.csv`. Add a script `scripts/redirects-to-seed.mjs`:

1. Read the CSV; skip rows whose source is a page you still serve; keep trailing-slash variants as separate sources.
2. Write the `redirects` array of `seed/seed.json` (`source`, `destination`, `type` = status, `enabled: true`, `groupName` = `group`), or POST each rule through the REST API in batches.
3. Apply to **staging first**; verify with `verify:urls` (Step 10.8); then to production. A seed's redirects apply when the seed is applied; for an already-set-up database load them through the admin API/CLI **[VERIFY]**.
4. Export the live redirects from the admin to `docs/redirects.csv` after edits, so Git stays the snapshot.

**Adapt the repo rule in `CLAUDE.md` §5:** *"Never change or remove a published URL without a 301 live before or at the deploy that removes it. Content changes: add the rule in the admin Redirects first. Code changes: add the row to `docs/redirects.csv` in the same commit. Change or delete existing redirects only in the admin: the database wins over the snapshot."*

### Step 10.4 Trailing slash and case **[VERIFY]**

Astro with `trailingSlash: "always"` may 404 slash-less requests when server-rendered. Test in spike S6. If needed add `src/middleware.ts` (sketch; verify paths to exclude):

```ts
import { defineMiddleware } from "astro:middleware";
export const onRequest = defineMiddleware(async (ctx, next) => {
  const { pathname, search } = ctx.url;
  const isFile = /\.[a-z0-9]{1,8}$/i.test(pathname);
  const reserved = pathname.startsWith("/_emdash") || pathname.startsWith("/_astro") || pathname === "/health";
  if (!isFile && !reserved && !pathname.endsWith("/") && ctx.request.method === "GET") {
    return ctx.redirect(pathname + "/" + search, 301);
  }
  return next();
});
```

Only redirect to a URL that exists (else you create a redirect to a 404): confirm with `verify:urls` that every slash-less variant in `extra-redirects.csv` returns 301 → 200.

### Step 10.5 Keep the old image URLs **[ADAPTED]**

Goal: `/wp-content/uploads/YYYY/MM/file.jpg` keeps returning the image (Google Images, hot-linkers). The reference copied each file in `docs/image-map.csv` to its old path at build time (733 mapped URLs, 285/285 sitemap images, 0 failures). With EmDash the originals live in the media store, not the repo, so choose:

| Option | How | Trade-off |
|---|---|---|
| **A. Legacy folder in the repo** | Commit the originals once (`legacy-uploads/`, ~60 MB; consider Git LFS), copy to `public/wp-content/uploads/` in a `prebuild` script | Simple; larger repo and Docker image |
| **B. Separate static app (recommended for big media sets)** | A second Dokploy *Static* application (`{{SITE}}-legacy-media`, Nginx) holding the files, routed on the same host with **Path** `/wp-content/uploads` (Domains → Path; Strip Path off) | Repo stays small; independent of redeploys; **[VERIFY]** path routing precedence in Traefik |
| **C. Exact-match EmDash redirects** | One 301 per old file to the new media URL (733 rules) | One extra hop; fine for browsers, slightly worse for image search; uses the redirect table |

Whichever you choose: a script verifies **every** old URL returns 200 (the reference result: 733/733, 285/285, 0 failures) and that no redirect rule starts at a served file. Also serve WordPress "size variant" URLs found in live HTML `srcset` (44 extra in the reference; serve the full-size picture).

### Step 10.6 Security headers and CSP **[ADAPTED]**

Cloudflare's `_headers` does nothing on Node. Set headers in **Astro middleware** (application level, so nonces work) and, for static ones, optionally in Traefik.

| Header | Value (reference) | Notes |
|---|---|---|
| `Strict-Transport-Security` | `max-age=31536000` | **No `includeSubDomains` and no `preload`** unless every subdomain is HTTPS-ready: it cannot be undone quickly |
| `X-Content-Type-Options` | `nosniff` | |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` | |
| `Content-Security-Policy` | per route group | **Nonce-based** for server-rendered pages: generate a nonce per request in middleware and put it on your inline scripts. (The reference computed SHA-256 hashes of inline scripts at build time; that only suits prerendered files.) Check whether your Astro version has built-in CSP support **[VERIFY]**. |
| `X-Robots-Tag: noindex` | on staging hosts and on `/_emdash/*` | EmDash's `robots.txt` already disallows `/_emdash/` |

CSP groups to define: **public pages** (self; Web3Forms action/connect; hCaptcha only on form pages; GA4 only when an ID is set; YouTube-nocookie/Spotify frames if used); **search** (only if WebAssembly is needed); **`/_emdash/` admin** (EmDash's React admin has its own needs: test with the console; do not break sign-in/media upload). Collection of lessons: allowed hosts must be added when a new embed or hot-linked image is introduced; fail the build/test when a page loads an unlisted origin. **Gate:** headless Chrome visits Home, a post, a case study, contact, search, 404 and the admin and reports **0 CSP violations**.

Caching headers: `/_astro/*` immutable one-year; media routes appropriate; HTML via **route caching** (Section 6/Dokploy), not browser caching.

### Step 10.7 SEO parity script **[PROVEN, retarget to a URL]**

`scripts/check-metadata.mjs` (reference) compares built pages with `docs/seo-metadata.json`: title, description, canonical, robots, `og:title/description/image/type`, article times, JSON-LD `@type`s, and also the sitemap, feed and robots.txt. **A difference passes only if a rule explains it** (e.g. "thank-you page is now noindex"); anything else exits 1 and lists the page. Reference result: 149 pages, **UNEXPLAINED: 0**, with each explained difference printed with its page count.

Change for SSR: instead of reading `dist/**/index.html`, **fetch each inventory URL from the staging origin** (`--origin https://staging.{{SITE}}`) with the same polite pacing, then run the same comparisons.

### Step 10.8 URL verification script **[PROVEN, retarget to a URL]**

`scripts/check-urls.mjs` checks, against a given origin:

- every `keep` row answers 200;
- every `301` row answers **one** 301 to the expected target, which answers 200 (no chains);
- every extra redirect (`extra-redirects.csv`) likewise;
- every old image URL answers 200 with the mapped file;
- every URL in the sitemap answers 200;
- no redirect rule's source is a page that is served.

Reference result at launch: 151/151 keep, 179/179 inventory 301s, 777/777 extra, 733/733 images, 285/285 old sitemap images, 148/148 sitemap pages: **FAILURES: 0**. Run it on staging before launch and on production right after the switch (Section 13). On Dokploy no Access-token workaround is needed.

### Step 10.9 Security checklist **[PROVEN items + ADAPTED items]**

- [ ] No secrets in Git (scan changed files; `.env` ignored; `.env.example` holds placeholders only).
- [ ] Admin: passkeys/GitHub only; users invited with least role; disabled users removed; admin not indexable; optional IP allowlist or Traefik basic auth in front of `/_emdash/`.
- [ ] Drafts and unpublished entries are **not** reachable logged-out (request them; check API and RSS/sitemap). **[VERIFY]** which `/_emdash/api` routes are public.
- [ ] Rate limiting at the edge for forms/comments endpoints (Traefik middleware) in addition to app limits.
- [ ] CSRF/origin checks; no permissive CORS.
- [ ] Dependency audit (`npm audit`), exact-pinned versions for security-sensitive packages, lockfile committed. Pin any CDN script and add Subresource Integrity (the reference pinned the CMS script and added an `integrity` hash).
- [ ] Container runs as non-root; only port 4321 exposed to Traefik; volume permissions minimal.
- [ ] Server hardening per Dokploy's *Production Hardening Guide* (host, Docker, Traefik).
- [ ] An **independent review** (Section 12) signs off.

### Step 10.10 Phase 7 gate

**Done when:** all redirects loaded in staging; `verify:urls` and `verify:seo` show 0 failures / 0 unexplained against staging; headers/CSP pass the browser test; old image URLs verified; independent security review has no open high findings.


---

## 11. Phase 8: Build and deploy on Dokploy **[ADAPTED]**

This replaces the reference project's Cloudflare Workers deploy (Workers Builds, `wrangler.jsonc`, D1, Access). Source: Dokploy documentation (docs.dokploy.com), read 11 Dec 2026. Dokploy menus change between versions: if a field name differs, find its equivalent and note it in the decision log.

### Step 11.1 Decide the shape of the deployment

| Choice | Recommendation | Why |
|---|---|---|
| Dokploy object | **Application** (single container), not Docker Compose | One service, one volume. Compose is only needed if you add a sidecar (e.g. a custom comments service) |
| Build type | **Dockerfile** | Reproducible; same image locally and in CI; lets you control Node and SQLite (FTS5) |
| Where the image is built | CI (GitHub Actions → GHCR) for production; Dokploy-side build is fine for the spike and small sites | Dokploy's production guidance warns that building on the server can exhaust memory |
| Replicas | **Exactly 1** | SQLite file + local media + the in-process scheduler do not support multiple writers. Scale up the machine, not the replica count |
| Update order | `start-first` with a health check, **but** see the SQLite caution below | Zero-downtime deploys |
| Persistence | One **named volume** mounted at `/app/data` (SQLite + uploads) | Dokploy **Volume Backups** only work with named volumes, not bind mounts |

**SQLite caution (important):** with `start-first` the new container starts while the old one is still running, and both open the same SQLite file for a few seconds. SQLite handles two readers well, but migrations on start (`emdash migrate`) while the old container writes can conflict. Safest sequence **[VERIFY in spike S10]**: use `stop-first` (a few seconds of downtime on deploy), or keep `start-first` and make sure migrations are idempotent and brief. Record what you chose.

### Step 11.2 The Dockerfile **[ADAPTED]**

Based on the multi-stage Node image shown in EmDash's Node deployment guide. Adjust names to the docs if they changed.

```dockerfile
# syntax=docker/dockerfile:1
# slim (Debian) rather than alpine: avoids the FTS5/musl surprises [VERIFY S7]
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Build-time public URL: prerendered pages and sitemaps need it
ARG EMDASH_SITE_URL
ENV EMDASH_SITE_URL=$EMDASH_SITE_URL
RUN npm run build                      # astro build (+ any prebuild/postbuild scripts, e.g. copy legacy images)

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/seed ./seed
RUN mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 4321
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4321/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "npx emdash migrate && node ./dist/server/entry.mjs"]
```

Notes:

- The `HEALTHCHECK` uses Node's `fetch`, because slim/alpine images may not have `curl`. (Dokploy's own example uses `curl`; do not copy it unless your image has it.)
- `src/pages/health.ts` (EmDash docs) returns `200` only when the database answers; build it as a *deep* check and keep it fast.
- `npx emdash migrate --check` can be run in CI against a copy of the production database to catch pending schema migrations before they hit production.
- The entry path (`./dist/server/entry.mjs`) is Astro's standalone output; confirm in your build.
- Add a `.dockerignore`: `node_modules .git .astro dist .env* docs migration .claude data`.
- Pin base image digests once stable.

### Step 11.3 Environment variables **[ADAPTED]**

Set in Dokploy → application → **Environment** (these are runtime variables). Build-time variables (`EMDASH_SITE_URL`) go in **Build Args** (Dockerfile build type). Never commit values; commit a `.env.example` with names only.

| Variable | Value | Notes |
|---|---|---|
| `EMDASH_SITE_URL` | `https://{{SITE}}` | Public origin. Required behind Traefik; also needed at **build** time |
| `EMDASH_ENCRYPTION_KEY` | generated: `npx emdash secrets generate` | **Back this up separately from the database.** Without it, encrypted values (e.g. integration secrets) are unreadable |
| `DATABASE_PATH` | `/app/data/emdash.db` | Must be on the volume |
| `HOST`, `PORT` | `0.0.0.0`, `4321` | |
| `EMDASH_OAUTH_GITHUB_CLIENT_ID` / `..._SECRET` | from the GitHub OAuth app | Owner creates and enters these |
| `S3_*` (endpoint, bucket, region, keys, public URL) | if media is on S3 | Names per EmDash's storage guide |
| `NODE_ENV` | `production` | |

Generate a secret locally and have the **owner** paste it into Dokploy; never into chat or Git.

### Step 11.4 Create the Dokploy application (UI procedure)

1. **Projects → Create project** `{{SITE}}` → environment `production`.
2. **Create service → Application** `{{SITE}}-web`.
3. **Provider**: GitHub (install the Dokploy GitHub App on the repo, branch `main`) *or* Docker image (if built in CI). **Build Type**: Dockerfile; Dockerfile path `./Dockerfile`; context `.`; add Build Args.
4. **Environment**: Step 11.3.
5. **Advanced → Volumes/Mounts → Volume Mount**: name `{{SITE}}-data` → mount path `/app/data`. (Named volume, so backups work.)
6. **Advanced → Cluster/Swarm settings**: set Health Check (`Test: ["CMD","node","-e","..."]` or rely on the image's `HEALTHCHECK`; interval 30 s; timeout 5 s; retries 3; start period 30 s), Update Config (`FailureAction: rollback`, `Order: stop-first` or `start-first`, see 11.1), Restart policy `any`. Replicas = **1**. Resource limits (memory/CPU) in the units Dokploy shows: bytes / nano-CPUs.
7. **Domains** (Step 11.6).
8. **Deploy.** Watch **Deployments → logs**. First successful boot: open `https://{{DOKPLOY_STAGING_OR_PROD_HOST}}/_emdash/admin` and run the setup wizard (create the first admin with a passkey).
9. **Rollbacks**: Advanced → enable **Rollback** so that each deployment keeps its image for one-click restore.

### Step 11.5 Auto-deploy **[ADAPTED]**

- With the GitHub provider, **Auto Deploy** triggers on push to the configured branch (`main` → production; a `staging` branch → staging app). No webhook setup is needed for GitHub.
- For CI-built images: after pushing to GHCR, call Dokploy's API (`POST /api/application.deploy` with header `x-api-key`) or use the application's **Webhook URL**. Store the key in GitHub Actions secrets. CI sketch (name the workflow `.github/workflows/deploy.yml`):

```yaml
on: { push: { branches: [main] } }
jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions: { contents: read, packages: write }
    steps:
      - uses: actions/checkout@v4
      - uses: docker/login-action@v3
        with: { registry: ghcr.io, username: ${{ github.actor }}, password: ${{ secrets.GITHUB_TOKEN }} }
      - uses: docker/build-push-action@v6
        with:
          push: true
          tags: ghcr.io/{{OWNER}}/{{REPO}}:${{ github.sha }},ghcr.io/{{OWNER}}/{{REPO}}:latest
          build-args: EMDASH_SITE_URL=https://{{SITE}}
      - run: >
          curl -fsS -X POST "{{DOKPLOY}}/api/application.deploy"
          -H "x-api-key: ${{ secrets.DOKPLOY_API_KEY }}" -H "Content-Type: application/json"
          -d '{"applicationId":"${{ secrets.DOKPLOY_APP_ID }}"}'
```

(Provider type "Docker" in Dokploy with the registry credentials configured under **Settings → Registry**. Check the exact API body in your Dokploy's OpenAPI document at `{{DOKPLOY}}/swagger`.)
- Pin to commit SHA tags in production so rollback is deterministic.

### Step 11.6 Domains, HTTPS and redirects **[ADAPTED]**

1. **Domains → Add domain**: Host `{{SITE}}`, Path `/`, **Container port 4321**, **HTTPS on**, Certificate **Let's Encrypt**. Add a second domain `www.{{SITE}}` the same way, then **Advanced → Redirects → preset "www to non-www"** (or the reverse, whichever the site uses canonically; it must match the old canonical).
2. DNS (at the registrar or Cloudflare) **A record** `{{SITE}}` → server IP; `www` CNAME → `{{SITE}}`. **Do not change production DNS until Step 13.**
3. Let's Encrypt HTTP-01 needs port 80 reachable and DNS pointing at the server; prepare the certificate on **staging** first. If the apex is still on the old host during testing, use a staging hostname (`staging.{{SITE}}`) with its own domain entry.
4. **Cloudflare in front** (optional): see Section 13.6.
5. **Application redirects** (Advanced → Redirects): regex/replacement rules with permanent flag for **host-level** needs only. Everything per-URL lives in EmDash's Redirects.
6. **Traefik rules** (Advanced → Traefik, file-provider, hot reload): use for custom headers or a `redirectregex` fallback for trailing slashes. Edit carefully: a bad rule can take the route offline; keep a copy.
7. **Basic auth / IP allowlist** for `/_emdash/` (optional hardening): a separate Domain entry with Path `/_emdash` and the Security (basic auth) option, or a Traefik `ipallowlist` middleware. Test that OAuth callbacks still work.

### Step 11.7 Persistence and backups **[ADAPTED]**

What must survive and be backed up:

| Asset | Where | How to back up |
|---|---|---|
| SQLite database | `/app/data/emdash.db` | A **consistent** copy: `sqlite3 /app/data/emdash.db ".backup /app/data/backup-$(date +%F).db"` then `PRAGMA integrity_check` (EmDash docs). Run via Dokploy **Schedule Jobs** (a command inside the application container, cron) |
| Uploaded media | `/app/data/uploads` (or the S3 bucket) | Volume Backup (named volume) or bucket versioning |
| `EMDASH_ENCRYPTION_KEY` | Dokploy environment | Store in the owner's password manager. **Without it the database backup is partly unusable** |
| Everything else | Git | |

1. **Dokploy → Destinations**: add an S3-compatible destination (access key, secret, bucket, endpoint, region) and **Test connection**.
2. **Volume Backups** (application → *Volume Backups*): create a backup for the named volume, destination above, cron e.g. `0 3 * * *`, retention, prefix, and *stop container during backup* **off** (the `.backup` job already produced a consistent copy; or on, if you accept seconds of downtime). Run it manually once.
3. **Schedule job** (before the volume backup, e.g. `0 2 * * *`): the `sqlite3 .backup` command above (install `sqlite3` in the image, or use a Node script with `node:sqlite`'s `backup`).
4. **Restore test** (do it once before launch, in a throwaway app): restore the volume backup (Dokploy requires the target volume not to exist), start the app, log in, count entries (reference total: 50 + 3 + 82 + pages), open 5 pages. **A backup you have not restored is not a backup.**
5. EmDash's JSON export (`emdash site export`) is for moving content between sites; it **cannot be restored as a backup** and omits users, comments and redirects.

### Step 11.8 Performance: route caching **[ADAPTED] [VERIFY]**

Because pages render per request, add EmDash route caching for the Node target (in `astro.config.mjs`): `cache: { provider: memoryCache() }` plus `routeRules` for the public routes with tags, and set `Astro.cache.set(cacheHint)` in templates (Section 6.3) so publishing invalidates only affected pages. Rules of thumb: cache listing and entry pages for minutes (not seconds); never cache `/_emdash/*`, search, or comment POST responses; verify with response headers (`x-cache`/`age`; names depend on the provider). Measure Lighthouse (mobile) cold and warm. If TTFB is still the bottleneck, put Cloudflare (or another CDN) in front with "cache everything" rules for HTML plus purge on publish **[VERIFY purge hooks]**.

Reference benchmarks to compare with (static site on Cloudflare): Lighthouse mobile Performance 94–100, Accessibility 98–100, Best practices 100, SEO 100 (except preview noindex), LCP under 2 s on most pages. Define your own target in the PRD (e.g. LCP ≤ 2.5 s p75, TTFB ≤ 400 ms on cached routes).

### Step 11.9 Staging and previews **[ADAPTED]**

| Need | Do this |
|---|---|
| A place where the owner reviews before launch (G6) | A second application `{{SITE}}-web-staging` at `staging.{{SITE}}`, own volume, own EmDash database, branch `staging`. Keep EmDash's **staging mode** on (noindex, nofollow). Also protect with Traefik basic auth to keep crawlers and strangers out |
| Branch/PR previews | Dokploy **Preview Deployments** (PR-based; needs a wildcard domain; not recommended for **public** repos). Each preview gets a fresh empty database unless you seed it: provide `seed/seed.json` and a small fixture dataset, **not** production data |
| Production data in staging | Restore a *copy* of the production DB backup into staging's volume; then **delete or anonymise comments, users and secrets**. Never expose commenters' data |
| Test the migration end-to-end | Run `5-load-emdash.mjs` against staging twice (idempotence), run the gates in Section 7.8, then wipe and re-run on production at cutover (or copy the staging DB to production once the owner has approved, which preserves exactly what was reviewed) |

Decision to record: **copy staging DB to production** (what you reviewed is what ships; passkeys/users must be re-created for the production domain) vs **re-run the import on production** (clean, repeatable, but not byte-identical). The reference project (static) did not face this; pick copy for small sites, re-import for sites with ongoing edits.

### Step 11.10 Automation with the Dokploy API/MCP **[ADAPTED]**

If a Dokploy MCP server is connected to your agent (the environment used for this project exposed one), the same procedure can be driven by an agent: `project-create` → `application-create` → `application-saveGithubProvider` (or `saveDockerProvider`) → `application-saveBuildType` → `application-saveEnvironment` (owner provides values out of band) → `mounts-create` (named volume) → `domain-create` → `volumeBackups-create` / `schedule-create` → `application-deploy` → `deployment-readLogs`. Rules: create the objects, but leave **secrets, DNS and the production domain attachment** to the owner (Section 2.4 G7/G8), and review each destructive call (`application-delete`, `volume` removal) with the owner first.

### Step 11.11 Phase 8 gate

**Done when:** staging app is healthy behind HTTPS; the health check passes; a deploy from a push works; a bad deploy rolls back automatically (test it by deploying a build that fails the health check); a volume backup ran and a restore was tested; env vars are documented in `.env.example`; owner can sign in with their chosen method; Lighthouse and security checks (Section 12) pass on staging.

---

## 12. Phase 9: QA and independent review **[PROVEN process, retargeted to staging]**

### Step 12.1 Automated checks (run by `bulk-worker`, re-run by the main session)

| Check | Command (reference names) | Pass criteria |
|---|---|---|
| Type + build | `npm run build` | 0 errors, 0 warnings |
| Unit tests | `npm test` | all pass (reference: 232) |
| Migration gates | `node scripts/migration/4-verify.mjs` against staging | Section 7.8 table |
| SEO parity | `npm run verify:seo -- --origin https://staging.{{SITE}}` | 0 unexplained |
| URL contract | `npm run verify:urls -- --origin https://staging.{{SITE}}` | 0 failures |
| Lighthouse (mobile and desktop; home, blog index, a post, an article, case-study index and single, contact, search) | `npx lighthouse <url> --preset=...` | A11y ≥ 95, Best practices ≥ 95, SEO 100 on production hosts, Performance: your PRD target |
| axe | `@axe-core/cli` or playwright + axe | 0 serious/critical |
| Impeccable | `npx impeccable detect <staging-url>` | no unresolved findings, or each explained |
| Link check | crawl staging | 0 broken internal links, 0 mixed content |
| Headers/CSP | headless browser visit of each template | 0 CSP violations; headers as Section 10.6 |
| Secret/PII scans | Appendix C | 0 hits |
| `npm audit --omit=dev` | | no high/critical without a documented exception |

Remember: staging is `noindex` by design, so Lighthouse SEO < 100 on staging is expected (the reference scored 69 for exactly this reason).

### Step 12.2 Manual checks by the owner (G6, G7)

Give the owner a **checklist page** (not a Markdown file): a list of what to try, each with a link. At minimum: look at every template at phone width; try the menu, search, filters, load more; submit **all four forms** and confirm the mail arrives; leave a test comment (and see it appear only after approval); open the old URLs they care about; sign in to the admin; edit a post, preview, publish, see it live; check the privacy policy; approve the consent text; confirm design sign-off (the reference left 2.5 and 5.7 for the owner).

### Step 12.3 Independent reviewer (the launch review) **[PROVEN]**

Use the `reviewer` agent (read-only, did not build anything). Give it:

- the PRD §13 acceptance criteria (Section 15), the URL decisions, the plan,
- **access only to the repo and the staging URL**,
- instructions: re-run every verification yourself, hunt for URLs *not in the inventory* that the old site served (this is how it found 777 missing redirects), check for personal data, secrets, indexation mistakes, accessibility regressions, and anything the plan says is done but is not.
- The report must contain a verdict (**ready / not ready**), numbered findings with severity, evidence (command and output), and a list of items only the owner can do.

Fix findings with `builder`, then re-review only the changed areas. The reference's first verdict was **not ready** (1 Dec); after fixing the gaps it was ready. Expect the same: treat "not ready" as normal.

### Step 12.4 Security review **[PROVEN]**

A separate `reviewer`/`architect` pass focused on: auth bypasses, CSRF, XSS (comments and forms), SSRF (media fetch/import), unauthenticated API routes, secrets in logs, drafts leakage, container privileges, rate limits. For EmDash specifically, list every public `/_emdash/api` route from the running app and justify each. The reference review found no high issues; record the same for your site.

---

## 13. Phase 10: Cutover, rollback and the first month **[PROVEN approach, ADAPTED mechanics]**

### Step 13.1 Preconditions (all must be true; a checklist the owner signs)

- [ ] Independent review verdict **ready**; owner sign-off on design (G6) and forms/comments/consent (G7).
- [ ] `verify:urls` and `verify:seo` pass on **staging**.
- [ ] Production (or staging, to be promoted) has: all content, redirects, media, settings; **EmDash "Go live"** is the *last* switch (staging mode is on until then).
- [ ] Backups run and one restore was tested.
- [ ] The **old WordPress site stays untouched and running** (reference: until at least 17 Dec, two weeks after launch) as the rollback target. Freeze edits on WordPress from the moment content was exported (or re-import deltas).
- [ ] Rollback plan written (13.4) and the old A-record IP recorded (Step 3.2).
- [ ] Search Console property verified in a way that survives the switch (DNS TXT, or add the new meta/file).
- [ ] DNS TTL lowered to 300 s at least 24-48 h before the switch.
- [ ] Mail records (MX/SPF/DKIM/DMARC) copied unchanged: **do not touch them**.
- [ ] Analytics and consent behaviour decided; privacy policy updated.

### Step 13.2 The switch (owner-attended, 30-60 minutes)

1. In Dokploy, add the production domain `{{SITE}}` (+ `www`) to the production application (Let's Encrypt will fail until DNS points at the server; that is expected).
2. At the DNS provider, change **A `{{SITE}}`** to the Dokploy server IP (DNS-only if on Cloudflare, until the certificate is issued). Keep the old IP written down. Do **not** change MX/TXT.
3. Wait for propagation (`Resolve-DnsName {{SITE}} -Server 1.1.1.1`, 8.8.8.8) and for the certificate (Dokploy domain shows valid; `curl -I https://{{SITE}}/`).
4. In EmDash admin: **Settings → General → Go live** (removes noindex), confirm Site URL.
5. Run **`verify:urls` and `verify:seo` against production** immediately. All 0.
6. Submit/refresh the **sitemap** in Search Console (`https://{{SITE}}/sitemap.xml`); use URL Inspection on the home page and 2-3 key pages.
7. Update external references you control (social profiles, email signatures, Google Business Profile).
8. Owner sends one real submission through each form; the agent confirms nothing else changed.

### Step 13.3 First 24 hours, week, month (agent + owner)

- **Day 0-1:** watch Dokploy logs and monitoring for 5xx; check EmDash's **404 log** (Redirects → 404s) every few hours; add redirects for real misses (anything from the old site: 301; junk probes: ignore). Re-check robots.txt and a few pages with "View source" for `noindex`.
- **Week 1:** Search Console → Pages (indexing) and Performance (compare clicks/impressions to the baseline from Step 4.x); Coverage errors; CWV report; confirm backups ran; check disk usage (`dockerDiskUsage`/volume size).
- **Weeks 2-4:** compare ranking pages with the inventory's `gsc_clicks`; fix any page that dropped (usually a title/description mismatch or a missing redirect). Only after two clean weeks, decommission WordPress (keep a final backup of it for a year). Reconsider the provisional URL decisions in `url-decisions.md` with real traffic.
- **Sitemap in Search Console.** The new sitemap normally has a different address from the old WordPress one (reference: `/sitemap_index.xml` became `/sitemap-index.xml`; the old address 301s to the new one). Submit the new index, then remove the old entries (this deletes only the entry, not pages). A sitemap index showing "processed successfully" while its child sitemap shows "Couldn't fetch", **0 discovered pages and a blank "Last read"**, usually just means Google has not fetched the child yet. Before worrying, confirm the child returns 200 `application/xml` with the expected URL count, also with a Googlebot user agent, that robots.txt allows it, and that no bot-blocking rule is on (reference: all fine). Wait 24-48 hours; if still failing after three days, use URL Inspection "Test live URL". Do not keep removing and re-adding it.
- Rotate any secret that was ever exposed during the work (the reference rotated the GitHub OAuth client secret after launch).

### Step 13.4 Rollback **[PROVEN approach]**

Two kinds:

| Situation | Action | Time |
|---|---|---|
| Bad deploy (app still reachable) | Dokploy → Deployments → **Rollback** to the previous image; EmDash content is unaffected | seconds-minutes |
| Site badly broken or database corrupt | Restore the last volume backup (11.7) into the app and redeploy; if recovery will take long, **switch DNS back**: `A {{SITE}} → {{OLD_IP}}` (DNS-only) | 5-30 min incl. TTL |
| Serious SEO/indexing mistake discovered later | Fix forward (redirects/titles); DNS rollback only if the old site is still the better content source | |

Keep WordPress running, with its own TLS and redirects untouched, for the whole stabilisation window.

### Step 13.5 Common cutover mistakes (all avoidable)

- Switching the apex DNS *before* the container has a valid certificate (use a staging host first; then flip).
- Forgetting `www` (the reference's `www` had a broken certificate on the old site; make sure the new `www` works or deliberately redirects).
- Leaving EmDash in staging mode (the whole site is `noindex`).
- Letting Let's Encrypt rate-limit you with repeated failed attempts: validate DNS first, then add the domain.
- Changing mail DNS.
- Forgetting that the old site's **Search Console verification** was a file/meta tag.
- Not testing the OAuth callback on the **production** hostname.
- **Admin protection tied to the old hostname.** (Cloudflare reference) The access policy covered only the `workers.dev` address, so after the custom domain went live `/admin` was open. A new Access application for `{{SITE}}/admin` and `{{SITE}}/api/admin` was needed, and its new audience tag had to be added to the Worker's `ACCESS_AUD` secret. On Dokploy the equivalent is whatever protects `/_emdash/admin`: check it logged out on the **production host**, right after DNS moves.
- **The temporary hostname keeps serving the site.** (Cloudflare reference) The `workers.dev` copy was switched off (`workers_dev: false`, `preview_urls: false` in the committed config so later deploys do not bring it back) and removed from the sign-in Worker's allowed origins. On Dokploy: remove the generated `traefik.me`/staging domains from production, keep staging behind a password and `noindex`, and confirm the old host answers 404 or redirects.
- **Your own machine still resolves the old server.** Right after the switch, `curl` from the owner's PC reached the old LiteSpeed server (local DNS cache). Check with `curl --resolve {{SITE}}:443:<new-ip> ...`, flush with `ipconfig /flushdns`, and compare with a public resolver (1.1.1.1) before declaring a problem.
- Leaving `always_use_https` off, or the `www` record unproxied/misredirected: verify HTTP to HTTPS, `www` to apex, and HSTS with `curl -I` on all four variants.
- Not recording the previous DNS records, Page Rules and Access applications (ids and values) **before** changing them. The reference launch record made rollback a two-line job.

### Step 13.6 Cloudflare in front of Dokploy (optional) **[ADAPTED]**

Dokploy's Cloudflare guide: use **Full (strict)** SSL/TLS mode with either a Let's Encrypt certificate on Traefik (works when the orange cloud is off during issuance, or via DNS-challenge) or a Cloudflare **Origin CA** certificate installed in Dokploy (Certificates). Flexible mode is not recommended (origin traffic is plain HTTP). When proxied: set `EMDASH_SITE_URL` to the public HTTPS origin; ensure real client IPs reach the app (Traefik `forwardedHeaders`/`CF-Connecting-IP`) so comment rate limits and IP hashing work; configure cache rules to bypass `/_emdash/*`, `/api/*` and anything personalised; **do not** enable Cloudflare Email Routing on the apex (MX).

---

## 14. Ongoing: how the owner edits after launch (replaces the Sveltia section) **[ADAPTED]**

1. Sign in at `https://{{SITE}}/_emdash/admin` (passkey or GitHub).
2. **Content → Posts/Articles/Case studies → New**: write in the rich-text editor, set the cover image and alt text, fill the **SEO panel** (title, description, OG image), choose categories, **Save draft → Preview → Publish** (or schedule). Published pages appear after route cache invalidation (seconds to minutes).
3. **Media**: upload images (alt text required by convention; the reference flagged 304 generic alts for the owner to improve).
4. **Settings**: site title/tagline, social links, GA4 ID, Web3Forms key (the forms stay disabled while it is empty), menus.
5. **Redirects**: add a rule *before* deleting or renaming anything public. Changing a slug auto-creates a 301; deleting does not.
6. **Comments**: review pending comments, approve or delete.
7. **Users**: invite editors with the lowest role that works; disable ex-staff.
8. **Never** edit code, DNS or Dokploy settings from the CMS side; changes to those go through the agent and Git.

Because content is no longer in Git, add this to the owner's routine: **monthly, download/verify one backup and test that it restores** (or ask the agent to run the restore drill).


---

## 15. Acceptance criteria (put these in the PRD; the reviewer checks them) **[PROVEN, adapted]**

1. **URL contract:** every inventory row is 200 or one 301 to a 200 (`verify:urls`: 0 failures); all extra WordPress variants redirect as live did; every old image URL returns 200.
2. **SEO parity:** `<title>`, meta description, canonical, robots, Open Graph, Twitter card, article times and JSON-LD types equal the baseline, except documented rules (`verify:seo`: 0 unexplained). Sitemap = the indexable set; robots.txt correct; no accidental `noindex`; EmDash staging mode off in production.
3. **Content fidelity:** migration gates in 7.8 pass; text unchanged except the approved spelling list; no personal data of commenters public or in Git.
4. **Look and feel:** owner-approved match to the reference at 1440/834/390 px, motion inventory restored, no horizontal overflow, keyboard focus visible, reduced motion respected.
5. **Accessibility:** axe 0 serious/critical; Lighthouse accessibility ≥ 95; WCAG 2.1 AA checks for contrast, names, focus order, forms.
6. **Performance:** Lighthouse mobile ≥ the PRD target on the template set; LCP/CLS/INP within target on cached routes; TTFB target met.
7. **Features:** four forms deliver to the owner; search returns expected results; RSS valid; comments approval-first and spam-resistant (13-point checklist 9.2); analytics only after consent.
8. **Security:** headers and CSP with 0 violations; admin protected; no public draft/PII leakage; dependency audit clean; independent security review has no open high finding.
9. **Operations:** health check; automatic rollback proven; backups scheduled **and restored once**; encryption key stored; monitoring/alerts for downtime (Dokploy notifications → email/Slack/Telegram); runbook for the owner.
10. **Independent launch review** verdict **ready**, with owner-only items completed and recorded.

---

## 16. Command cheat sheet

```powershell
# Project
npm create emdash@latest                 # scaffold (Node target, Starter)
npm install emdash @astrojs/node @astrojs/react react react-dom   # into an existing Astro project
npx emdash secrets generate --write .env
npx emdash doctor                        # environment sanity checks
npx emdash migrate --check               # pending migrations? (CI)
npx emdash migrate                       # apply
npx emdash seed seed/seed.json           # apply collections/taxonomies/menus/redirects
npx emdash types                         # regenerate emdash-env.d.ts
npx emdash import wordpress <file.xml>   # CLI importer (admin importer is the primary route)
npx emdash export-seed                   # dump current schema as a seed
npx emdash site export / import          # move content between sites (NOT a backup)
npx emdash login <url>                   # authenticate the CLI to a deployed site (for scripts)
npx emdash content ... / media ... / schema ... / taxonomy ... / menu ... / search ...

# Local run
npm run dev ; npm run build ; node dist/server/entry.mjs

# Reference-project scripts (adapt origin flags; see Appendix C)
node scripts/migration/1-fetch-pages.mjs ; 2-convert.mjs ; 3-download-media.mjs ; 4-verify.mjs
npm run verify:urls -- --origin https://staging.{{SITE}}
npm run verify:seo  -- --origin https://staging.{{SITE}}
npm test ; npm audit --omit=dev

# Containers
docker build -t {{SITE}}-web --build-arg EMDASH_SITE_URL=https://{{SITE}} .
docker run --rm -p 4321:4321 -v ${PWD}/.tmp-data:/app/data --env-file .env {{SITE}}-web

# DNS / TLS checks
Resolve-DnsName {{SITE}} -Type A -Server 1.1.1.1
curl.exe -sSI https://{{SITE}}/ ; curl.exe -sSI http://{{SITE}}/ ; curl.exe -sSI https://www.{{SITE}}/

# SQLite backup (inside the container)
sqlite3 /app/data/emdash.db ".backup /app/data/backup-$(date +%F).db" && sqlite3 /app/data/backup-*.db "PRAGMA integrity_check;"
```

---

## 17. Pitfalls and fixes (from the reference project; apply them in advance)

| # | Pitfall | Fix |
|---|---|---|
| 1 | **Bash heredocs mangle backslashes** in JS regexes (empty fields, "Nothing to repeat" errors) | Write scripts with the file-writing tool, not shell heredocs |
| 2 | **Headless Chrome `--screenshot` flakiness** | Drive Chrome through a DevTools-protocol script; own profile dir; own port; wait for network idle |
| 3 | **Leftover headless Chrome processes** exhausted memory/paging file | Kill only your own PIDs after each run; one browser per agent |
| 4 | Sub-agents **committed and pushed** despite "do not commit" | Say it in every brief; after each report run `git status`, `git log origin/main..` and fix honestly |
| 5 | Sub-agent started in `.claude/worktrees/...` (wrong cwd) | Give absolute paths to the main checkout in every brief |
| 6 | `:focus-within` showed blue borders after a mouse click | Use `:has(a:focus-visible)` for cards |
| 7 | Global `figcaption {text-align:center}` leaked into the testimonial slider | Scope text-align rules to their component |
| 8 | `.m-wipe {position: relative}` cancelled `position: sticky` on Expertise photos | Use a higher-specificity selector for the sticky column or exclude it from the wipe rule |
| 9 | Sveltia's stock-photo providers silently dropped `ogImage` | (Sveltia-specific.) For EmDash: confirm the OG image field persists through the media picker in spike S4 |
| 10 | Unpinned CMS script versions break the admin | Pin versions (and SRI for CDN scripts); EmDash is an npm dependency, so lock it in `package-lock.json` and review upgrades |
| 11 | Cloudflare `_redirects` limits (2,000 static / 100 dynamic) and 307 on slash-less paths | (Cloudflare-specific.) On EmDash the redirect table has no such cap; test slash-less paths for status 301 |
| 12 | WordPress variants missing from the inventory (short URLs, `_wp_old_slug`, `comment-page-1`, `/2/`) | Step 4.4 probes; the independent reviewer should try to find more |
| 13 | **Mail MX** at a third party; enabling mail routing on the apex would break it | Check MX first; never touch it |
| 14 | An agent's claim contradicted the evidence (titles "overwritten") | Diff against the committed file before accepting any claim |
| 15 | Owner cannot judge `.md` files | Build a visual side-by-side page; delete afterwards |
| 16 | Live motion cannot be judged from screenshots | Measure in a real browser (GSAP-driven theme); one table row per effect |
| 17 | Re-running the converter overwrote later CMS edits | Idempotent upsert **and** a backup marker; never re-run import on production after editors started |
| 18 | `wrangler preview` needs a `previews` block | (Cloudflare-specific.) On Dokploy use staging app/preview deployments |
| 19 | Comments design assumed Cloudflare Email Routing | Decide on notifications after checking the mail setup |
| 20 | Pagination that returns 200 forever inflated the inventory | Crawl until a page shows no new items; drop the rest |
| 21 | Loading hCaptcha on every page hurt performance/privacy | Load on first use of a form |
| 22 | Gallery posts missed LCP because body images had no `srcset` | Responsive images for **body** images too, cover quality ≈ 60 |
| 23 | Generic alt text (304 of 400 images) | Flag for the owner; never leave alt empty |
| 24 | Letter-roll button animation broke letter-spacing; scroll dot moved the wrong way; skeleton loading expected on listings; header button needed the curtain reveal | Compare each micro-interaction against the live site in a real browser at the end of Phase 5; keep a list of the owner's feedback rounds |
| 25 | **EmDash/Dokploy specific:** two containers open the SQLite file during `start-first` deploys | 11.1: use `stop-first`, or verify migrations are safe; one replica only |
| 26 | **EmDash/Dokploy specific:** passkeys/OAuth sessions break when users start from `www.` or a staging host | Always sign in from the exact `EMDASH_SITE_URL` host |
| 27 | **EmDash/Dokploy specific:** `EMDASH_SITE_URL` missing at build/run behind Traefik → `http://` URLs in sitemap/JSON-LD/OAuth | Set both build arg and runtime env |
| 28 | **EmDash/Dokploy specific:** volume bind mounts cannot be backed up by Dokploy Volume Backups | Use a named volume |
| 29 | **EmDash/Dokploy specific:** alpine images lack `curl` and may lack FTS5 | Use `node:22-slim`; health check via Node; probe FTS5 |
| 30 | **EmDash/Dokploy specific:** the encryption key lives only in env | Back it up in a password manager |
| 31 | The hCaptcha challenge opened behind the modal contact popup (live bug, day 1) | `data-challenge-container` inside the dialog (Step 9.1); test every form **in its popup**, not only on its page |
| 32 | A bulk-worker ticked a plan task as done without running its done-check | Re-run the done-check yourself before accepting a tick; untick honestly |
| 33 | A reviewer sub-agent force-stopped **all** `workerd` processes on the machine | Extend pitfall 3 to every dev server: kill only PIDs you started, and say so in the brief |
| 34 | Stopping a background `npm run preview` task left the server alive (port still bound, next start failed) | Stop it with `astro preview stop`, then check the port is free |
| 35 | Long-running polls inside one API/MCP call time out after about 30 s | Poll with single waits of 28 s or less, or run a background shell loop that you are notified about when it ends |
| 36 | A privacy policy that did not match what the code stores | Section 9.7: write it from the code and re-check after each feature |
| 37 | A new sitemap's child file showed "Couldn't fetch" for the first day | Step 13.3: verify the file, then wait; do not resubmit repeatedly |

---

## 18. Effort and timeline (how long the reference took) 

| Phase | Reference duration (agent time, with owner waits) | Notes |
|---|---|---|
| 0 Preflight + bootstrap | ½ day | mostly owner inputs |
| 1 Inventory + SEO baseline + URL decisions | 1 day | crawl is paced; the extra-redirects probe took the most care |
| 2 Brand + design reference + shape docs | 1 day | |
| 3 (here) EmDash spike + foundation | **est. 2-3 days** | not measured; replaces Cloudflare/Sveltia setup |
| 4 Content migration | 1 day | 82 case studies were the hard part |
| 5 Templates + pages | 1-1.5 days | plus a feedback round on motion (½ day) |
| 6 Features | 1 day | comments/search will cost more on EmDash until the spike answers S7/S8 |
| 7 Redirects/headers/security | 1 day | |
| 8 Dokploy deploy + backups | **est. 1 day** | not measured |
| 9 QA + independent review + fixes | 1 day | |
| 10 Cutover | ½ day + a 2-week watch | |

Roughly **8-11 working days** for a site of this size (≈330 URLs), most of it agent work with short owner approvals.

---

## 19. Decision log template (keep in the PRD)

```
| # | Date | Decision | Options | Chosen | Why | Owner approved? | Revisit when |
|---|------|----------|---------|--------|-----|-----------------|--------------|
| D1 | | Rendering: SSR vs prerender | | | | | after Lighthouse on staging |
| D2 | | Media storage: volume vs S3 | | | | | |
| D3 | | Comments: EmDash vs custom | | | | | after spike S8 |
| D4 | | Old image URLs: A/B/C (10.5) | | | | | |
| D5 | | Trailing slash handling | | | | | after spike S6 |
| D6 | | Update order: start-first vs stop-first | | | | | after spike S10 |
| D7 | | Staging DB copy vs re-import | | | | | |
| D8 | | Admin login: passkey / GitHub | | | | | |
| D9 | | Analytics consent model | | | | | |
| D10| | Pagination/date/author archives: 301 targets | | | | | with Search Console data |
```

---

## 20. Register of unverified items ([VERIFY]) and where the answer goes

All EmDash/Dokploy facts below were read from official docs on 11 Dec 2026 and **not executed**. Answer each in the spike (Section 6.0) and write the result next to it.

| # | Item | Spike | Doc to re-read |
|---|---|---|---|
| V1 | `resolveEmDashPath()` behaviour with overlapping URL patterns (`/{slug}` for posts and pages) | S3 | EmDash *Querying content* |
| V2 | Trailing-slash behaviour under Node SSR (`trailingSlash: "always"`) and the need for middleware | S6 | Astro config + adapter docs |
| V3 | Comments: moderation UI, spam controls, public API shape, import fidelity | S8 | (no guide found; read source/plugins) |
| V4 | FTS5 availability on the chosen Node image | S7 | EmDash *Search* + Node deployment |
| V5 | Portable Text rendering of galleries/captions/embeds; custom block components | S3 | EmDash *Portable Text* |
| V6 | Redirect rules cannot shadow routed pages; behaviour of extension paths | S5 | EmDash *Redirects* |
| V7 | Loading seed `redirects` into an existing database; REST/CLI routes for bulk load | S5 | EmDash *Seed file*, *CLI*, *REST API* |
| V8 | Astro CSP support vs nonce middleware; EmDash admin CSP needs | S9 | Astro docs; EmDash admin |
| V9 | Serving `public/wp-content/uploads` from the Node adapter; Traefik path routing for a legacy static app | S1/S10 | Astro Node adapter; Dokploy Domains |
| V10 | Custom (non-collection) site settings for GA4 ID, Web3Forms key etc. | S1 | EmDash *Settings* |
| V11 | Whether `start-first` deploys are safe with SQLite + migrate on start | S10 | EmDash Node deployment; Dokploy Update Config |
| V12 | Cache invalidation on publish and CDN purge hooks | S11 | EmDash *Caching* |
| V13 | Public vs private `/_emdash/api` routes; draft leakage | S9 | EmDash *API reference* |
| V14 | Rank Math/Yoast field import with the exporter plugin; titles exactly preserved | S2/S4 | EmDash *WordPress migration* |
| V15 | `emdash content/media` CLI sufficiency for the scripted pipeline (Route B) | S2 | EmDash *CLI* |
| V16 | Dokploy health-check/update-config field names in your Dokploy version; API body for `application.deploy` | S10 | Dokploy *Advanced → Cluster*; `{{DOKPLOY}}/swagger` |
| V17 | Preview deployments with SQLite (fresh DB per preview) | S10 | Dokploy *Preview Deployments* |
| V18 | Real-client-IP handling behind Traefik/Cloudflare for rate limits | S8 | Traefik forwardedHeaders; Dokploy Traefik |

---

## 21. Lessons learned (process; keep these in `CLAUDE.md`)

1. **Write the contract before the code.** URL inventory + SEO baseline + acceptance criteria first; every later check is a script against them.
2. **Verify, do not trust**: sub-agent reports are inputs, not evidence.
3. **One concern per commit, commit only when asked, no AI attribution.**
4. **Owner-visible review artifacts** beat documents: side-by-side pages, preview URLs, checklists.
5. **Motion and feel need real-browser measurement**; reserve a feedback round for them.
6. **Independent review** finds what builders cannot (it found 777 redirects).
7. **Keep the old site alive** until the new one has been indexed cleanly for two weeks.
8. **Secrets and personal data**: never in chat, Git or reports; scan before every release.
9. **Write down every decision taken for the owner** so it can be reversed.
10. **Prefer boring**: fewer dependencies, plain CSS, minimal JS, one container.
11. **Test the thing the visitor actually uses.** The popup form was "tested" through the Contact page; the real bug lived only in the popup.
12. **Say what you could not check.** The agent does not solve captchas or enter sign-in codes: it proves structure, and the owner proves the real flow. Record both.

---

## 22. Launch-week lessons (added 11 Dec 2026, after the launch of 3 Dec)

Everything here happened after the cutover of the reference project. Sections 9.1, 9.2, 9.6, 9.7, 13.3, 13.5 and 17 carry the detail; this is the short list to read before launch.

**22.1 Before you tell the owner "launched"**
1. Run the owner's real tests the same day: all four forms through every entry point (page **and** popup), one comment through approval, one admin edit saved, one analytics hit. The reference found its only live form bug (captcha behind the popup) this way, a day late.
2. Re-run the URL check against **production** and the SEO check; compare the sitemap count with the build.
3. Check the admin from a logged-out browser on the production host.
4. Confirm the old/temporary hostnames no longer serve the site.

**22.2 Decisions the owner made that you should offer up front**
- Analytics consent: opt-in (Section 9.6). Cost: lower analytics numbers.
- Comment e-mail notices: dropped. Cost: weekly manual check of the moderation page.
- Captcha fallback: email and WhatsApp line. Cost: none.
- Privacy policy: rewritten from the code and approved before launch, corrected again after launch (Section 9.7).

**22.3 Keyword and title check (the owner worried that the main keyword was "everywhere")**
Measure before opining. A script over the built pages counted the phrase "WordPress developer" in the reference site: titles 7 of 148 pages (home and the main section pages), meta descriptions 6, main headings 1 (home), alt text 0 of 469, home body text 5 times in about 1,280 words, blog posts almost never. That is focused targeting, not stuffing. Recommendations given, in order: (1) change nothing for 6-8 weeks after a migration, so a ranking move can be attributed; never change URLs that contain the keyword; (2) later, vary the inner-page titles instead of repeating one suffix, and drop self-praise ("Best") from inner pages; (3) support the phrase with real content (case studies, articles, testimonials); (4) set up or refresh a Google Business Profile for local terms; (5) take a Search Console baseline for the phrase (clicks, position, ranking page, last 3 months) and change one or two titles first, then compare.

**22.4 Not yet proven at the time of writing**
- A real hCaptcha challenge completing inside the popup on the live site (structure verified in a local copy; owner confirmation pending).
- The consent card on a phone.
- Lighthouse/axe on production, the slow gallery pages, the redirect fail-open drill, and the GitHub client secret rotation.

---

# Appendices

## Appendix A: Agent brief templates

**A1. Builder brief**

```
TASK: <plan task id and one-line goal>.
WORK IN: {{REPO_DIR}} (absolute path; do not use any .claude\worktrees folder).
READ FIRST: CLAUDE.md, docs/PRD.md, docs/IMPLEMENTATION_PLAN.md (task <id>), <design docs>.
OWNER RULES (binding): <quote them>.
SCOPE: change only <files/areas>. Do NOT touch <areas other agents own>.
DO: <numbered steps>.
VERIFY (report the numbers): npm run build (0 errors/warnings); npm test; <specific checks>; look at the result in a browser at 1440/834/390.
DO NOT: git add/commit/push; deploy; change DNS/Dokploy/secrets; log in anywhere; submit forms; install packages without a one-line justification.
REPORT: files changed; evidence (commands + output); what still differs from the live site; decisions you took; what you did not do.
```

**A2. Reviewer brief**

```
You did not build this. Read-only. Repo: {{REPO_DIR}}. Staging: https://staging.{{SITE}}.
Re-run every check yourself (do not trust the plan's ticks): build, tests, verify:urls, verify:seo, migration verify, scans for secrets/PII.
Look for what the inventory missed: URLs the old site served that the new site 404s (probe WordPress variants, feeds, short URLs, old slugs, image sizes).
Check PRD §13 criteria one by one. Return: verdict (ready / not ready); findings (severity, evidence, fix suggestion); items only the owner can do.
```

**A3. Bulk-worker brief** (crawl/metadata/format): list inputs, outputs and exact column schemas; "do not make judgement calls; list ambiguous items separately"; polite pacing; no logins; no personal data.

**A4. Architect brief** (schema/URL decisions/security design): provide the goal, constraints, inputs; ask for a decision document with a rules table, trade-offs, a recommendation and a "done when".

## Appendix B: Bootstrap file skeletons

**B1. `CLAUDE.md` (adapted)**

```markdown
# CLAUDE.md: {{SITE}}
Read docs/PRD.md first, then docs/IMPLEMENTATION_PLAN.md.
## 1. Project
Rebuild of {{SITE}} from WordPress/Elementor to Astro + EmDash (Node, SSR) deployed on Dokploy. #1 non-negotiable: preserve search rankings (same URLs or 301s, same titles/descriptions). Look and feel match the current site.
## 2. Git rules
No AI attribution anywhere (commits, PRs, comments). Do not change git config. Commit/push only when asked. Never force-push main. Short conventional messages. Never commit secrets (.env, keys, OAuth secrets).
## 3. Coding principles
Think before coding (state assumptions); simplicity first (no speculative features, no new dependency without a one-line reason); surgical changes; goal-driven (define a verifiable "done"); static/plain by default, JS only where interaction needs it.
## 3.5 Model routing
[Opus] -> architect, [Sonnet] -> builder, [Haiku] -> bulk-worker; sign-offs -> reviewer (never the builder).
## 4. Stack
Astro (latest stable), TypeScript strict; EmDash (content in DB, Portable Text); @astrojs/node standalone; Docker; Dokploy (Traefik); SQLite on a named volume; Web3Forms; GA4 behind consent.
## 5. SEO guardrails
Never change/remove a published URL without a 301 live before or at the deploy. Add the rule in EmDash Redirects first (content changes) or docs/redirects.csv + seed (code changes). docs/url-inventory.csv rows must resolve to 200 or 301->200. Trailing-slash behaviour = old site. No noindex except /_emdash, thank-you pages, search, staging hosts.
## 6. Commands / 7. Paths
(see runbook Section 16)
```

**B2. `docs/PRD.md` outline:** 1 Summary · 2 Goals/non-goals · 3 Users · 4 Information architecture (URL table) · 5 Functional requirements · 6 SEO requirements · 7 Features (forms, comments, search, analytics, RSS) · 8 Content model (EmDash collections) · 9 Non-functional (performance, a11y, security) · 10 Design · 11 Architecture (Astro + EmDash + Dokploy) · 12 Phases · 13 **Acceptance criteria** (Section 15) · 14 Open questions · 15 Decision log.

**B3. `docs/IMPLEMENTATION_PLAN.md` format:**

```
## Phase N: <name>
- [ ] N.1 [Sonnet] <task>. Done when: <verifiable check>.
- Notes (dated): <what was done, evidence, deviations>
```

**B4. `.claude/agents/<name>.md` frontmatter**

```
---
name: builder
description: Default implementation agent for components, pages, EmDash integration, forms, redirects. Tasks tagged [Sonnet].
model: sonnet
---
<operating rules: follow CLAUDE.md; absolute paths; never commit; report evidence>
```

(reviewer: `model: opus`, `tools: Read, Grep, Glob, Bash`.)

## Appendix C: Script catalog (inputs → outputs; copy from the reference repo `jyothisjoy/joejoy`, `scripts/`)

| Script | Purpose | Input | Output | Change for this runbook |
|---|---|---|---|---|
| `check-urls.mjs` (+ `check-urls-lib.mjs`) | URL contract | `docs/url-inventory.csv`, `docs/extra-redirects.csv`, `docs/image-map.csv`, sitemap | exit 0/1 + report | Add `--origin`; no Cloudflare Access workaround |
| `check-metadata.mjs` | SEO parity | `docs/seo-metadata.json`, built HTML | report, `UNEXPLAINED: n` | Fetch from `--origin` instead of `dist/` |
| `generate-redirects.mjs`, `redirects-convert.mjs` | Build `docs/redirects.csv` from decisions | inventory CSVs | `docs/redirects.csv` | Replace `_redirects` output with `redirects-to-seed.mjs` |
| `redirects-seed.mjs` | Load redirects into D1 | `docs/redirects.csv` | D1 rows | Replace with EmDash seed/API loader |
| `migration/1-fetch-pages.mjs` | Cache rendered live pages | inventory | `migration/raw/live/*.html` | unchanged |
| `migration/2-convert.mjs` | HTML → content records | cached pages, WXR meta, `seo-metadata.json` | `.md` files | Emit EmDash payloads (Portable Text) |
| `migration/3-download-media.mjs` | Download images/video | assets list | files, `docs/image-map.csv` | Upload to EmDash media / S3 |
| `migration/4-verify.mjs` | Migration gates | live cache + site | pass/fail with counts | Read from staging origin |
| `import-wp-comments.mjs` | Approved comments → store | WXR | comment rows (no PII) | Prefer EmDash importer; keep as fallback |
| `build/copy-old-images.mjs` | Old image URLs | `docs/image-map.csv` | `dist/wp-content/uploads/...` | Output to `public/wp-content/uploads` (10.5 A) |
| `build/headers.mjs` | `_headers` + CSP hashes | built HTML | `_headers` | **Drop**; replace with middleware (10.6) |
| `build/site-data.mjs` | Search/listing data | content | JSON | Replace with EmDash queries |
| `scripts/test/*.test.mjs` | Unit tests for the scripts | | | Keep |

**Schemas:** inventory CSV columns (Step 4.2); `docs/redirects.csv`: `source,target,status,group,notes,origin`; `docs/extra-redirects.csv`: `old_path,new_path,group,live_chain,live_url`; `docs/image-map.csv`: `old_url,new_asset`; `docs/seo-metadata.json`: `{ "/path/": { title, description, canonical, robots, h1, og:{title,description,image,type}, twitter:card, article:{published_time,modified_time}, jsonld:[types] } }`.

**Scans to run before every release**

```powershell
git diff --cached --name-only | Select-String -Pattern '\.env|\.dev\.vars|secret|credentials'
Select-String -Path (git ls-files) -Pattern '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' -List   # review: only the owner's public addresses allowed
Select-String -Path (git ls-files) -Pattern '\b\d{1,3}(\.\d{1,3}){3}\b' -List                       # IPs: only documentation/rollback addresses allowed
```

## Appendix D: Optional accelerator: the `astro-conversion` skills

The environment used for this project also had a set of skills for automated site conversion (`astro-conversion:capture-site`, `convert-site`, `parity-gates`, `visual-review`, `launch-audit`, `pre-launch`, `post-launch`, `suggest-improvements`, `guide`). **They were not used in the jyothisjoy.com project**, so nothing here is proven with them. They cover the same ground as Phases 1, 4, 9 and 10 (capture, parity gates, visual diff, launch audit, post-launch monitoring) but target a **static** Astro output with a pull request, not EmDash. Use them for the *capture* and *audit* steps (read-only), and keep the EmDash-specific content and deploy work in this runbook. Run `astro-conversion:guide` to see their options.

## Appendix E: Reference design for a custom comments service (fallback for S8)

Summary of `docs/comments-design.md` in the reference repo (498 lines), for the case EmDash's built-in comments fail the checklist in 9.2:

- **Model:** one `comments` table: `id, post_slug, parent_id, author_name, body, status (pending|approved|rejected|spam), created_at, ip_hash, ua_hash`. No email, ever.
- **API:** `GET /api/comments?post=<slug>` returns approved only (id, parent, name, body, date); `POST /api/comments` (challenge token, honeypot, rate limit per IP /64 hash, max pending, duplicate hash); admin `PATCH/DELETE /api/admin/comments/:id` behind authentication; fail closed when disabled (`COMMENTS_OPEN=false` hides the form and rejects POST).
- **Input:** Markdown subset → sanitised HTML on the server; strip control, zero-width and bidi characters but **keep ZWJ/ZWNJ** for Indic scripts and emoji; links `rel="nofollow ugc noopener"`.
- **Privacy:** salted IP hash, deleted after ~30 days by a scheduled cleanup; privacy-policy text.
- **Widget:** progressive enhancement; builds DOM with `createElement`/`textContent` only (no `innerHTML`); works if the API is down.
- **Tests:** one per row of the 13-point checklist (Section 9.2).
- **On Dokploy:** implement as an Astro API route in the same app using the same SQLite database (separate table, separate migration), challenge via Turnstile/hCaptcha, rate limiting in-process plus a Traefik rate-limit middleware.

## Appendix F: Source documentation checked for the EmDash/Dokploy parts (11 Dec 2026)

- EmDash: docs.emdashcms.com: Getting started, Node deployment, Configuration, Collections/seed, Redirects, SEO, Search, Auth, WordPress migration (importer + EmDash Exporter), CLI, Caching, Backups, Plugins.
- Dokploy: docs.dokploy.com: Applications (Build types, Auto Deploy, Domains, Volumes/Mounts, Volume Backups, Health Check/Update Config, Rollbacks, Preview Deployments, Redirects, Security), Going to Production, Cloudflare domain guide, Registry, API/CLI.
- Astro: docs.astro.build: `@astrojs/node`, on-demand rendering, middleware, `trailingSlash`.

Re-read the relevant page before each use; menus and option names move between releases.

---

*End of runbook. Version 1.1. Reference project facts are from the jyothisjoy.com rebuild (30 Nov – 4 Dec 2026); EmDash/Dokploy steps are documentation-derived and must be confirmed by the Section 6.0 spike.*
