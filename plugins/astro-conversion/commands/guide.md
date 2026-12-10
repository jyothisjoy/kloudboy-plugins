---
description: Show every astro-conversion option - skills, intake questions, script flags, site commands
---
Print the guide below to the person exactly as written, as markdown. Do not run anything, read
any file, or add to it. After it, add one line: "Start with `/astro-conversion:convert-site
<url>`."

# astro-conversion guide

## What you can make

| Output | How to ask |
|---|---|
| Static Astro site, same URLs, content, SEO and look (default) | `/astro-conversion:convert-site https://example.com` |
| Editable EmDash hotel site on Docker (Dokploy) | the same, and say "EmDash" or "my team edits the content" |

## Skills

| Command | What it does |
|---|---|
| `/astro-conversion:convert-site <url>` | The whole run: intake, capture, plan, build, gates, visual review, staging, PR. Run it again in the site folder to resume |
| `/astro-conversion:convert-site --apply <id>` | Apply one item from `docs/suggestions.md` as a proposal |
| `/astro-conversion:capture-site <url>` | Only crawl the live site into `capture/` (read-only, paced) |
| `/astro-conversion:parity-gates` | Build `baseline/` from the capture, or check a build against it |
| `/astro-conversion:visual-review` | Screenshots of live and new at 390, 768, 1440 px, pixel diff, style check |
| `/astro-conversion:suggest-improvements` | List what is worth fixing on the converted site; changes nothing |
| `/astro-conversion:pre-launch` | Gate a launch from the repository and its production build |
| `/astro-conversion:launch-audit <url>` | Audit a staging or live site for launch problems, read-only |
| `/astro-conversion:post-launch <url>` | Check the DNS cutover and watch the first 30 days, read-only |

## The intake questions (asked once; reply "go" for every default)

| # | Question | Default |
|---|---|---|
| 1 | Repository | New private GitHub repo `<you>/<host>` in `./<host>` |
| 2 | Hosting | Vercel (or Cloudflare Pages); staging public but noindexed, or behind Vercel login |
| 3 | Domain | The live domain stays; you move DNS on launch day |
| 4 | Forms that post | Formspree with the same fields, or a service you name |
| 5 | Test address | None, so no test submission is sent |
| 6 | Search Console | You export its data before DNS moves |
| 7 | Consent and tags | Every tag found carries over; name any to drop |
| 8 | Redirects | Every redirect the crawl finds; send an .htaccess or plugin export to add more |
| 9 | Pages to keep or leave out | None; leave a section out by its path (`/news-room/`) |
| 10 | Components | Off; "components" turns repeated blocks into Astro components at the end |
| 11 | WordPress MCP | The site's MCP server from `claude mcp list`, read-only; "no MCP" skips it |

## Capture flags (`capture-site/scripts/capture.mjs <origin> --out capture`)

| Flag | Effect |
|---|---|
| `--polite` | One request at a time, 2.5 s apart, for hosts with a bot wall |
| `--delay <ms>`, `--concurrency <n>` | Pace: default 400 ms between starts, 4 in flight |
| `--resume` | Continue a stopped crawl from `capture/state.json` |
| `--max <n>` | Stop after n pages (resume later) |
| `--exclude /a/,/b/` | Never read paths under these prefixes |
| `--seed <path>`, `--seed-file <file>` | Also request these URLs (old URLs, MCP seeds, Wayback pass) |
| `--verify-shortlinks` | Request every `?p=` shortlink to confirm its redirect |
| `--include-query` | Keep query strings on URLs |
| `--no-rest`, `--no-wayback` | Skip the REST API or the Wayback Machine for discovery |
| `--ua "<string>"` | User agent (default desktop Chrome) |

## WordPress MCP flags (`capture-site/scripts/wp-mcp.mjs <origin> --out capture`)

| Flag | Effect |
|---|---|
| `--claude-config <name>` | Use that MCP server's url and credentials from Claude Code's config |
| `--mcp-url <url>` | Endpoint override (else `WP_MCP_URL`, else `<origin>/wp-json/mcp/wp-content`) |
| `--content` | Also keep post content and Elementor forms, for an EmDash import |
| `--skip-types <a,b>` | Post types not seeded |
| `--delay <ms>` | Time between calls (default 400) |

Credentials come from the config or `WP_MCP_AUTHORIZATION`; never paste them in chat.

## EmDash site

| Command | Effect |
|---|---|
| `convert-site/scripts/init-emdash.mjs --dir <site> --capture capture` | Scaffold the site and build the import |
| ... `--skip-types <a,b>` | Post types not imported |
| ... `--site-text <file>` | Short texts for the Site text collection |
| `npm run import` | Apply seed, SEO fields and forms into `data/`; safe to rerun |
| `npm run import -- --skip-media` or `IMPORT_SKIP_MEDIA=1` | Keep images on the old site's URLs |
| `npm run dev` | Run locally; admin at `/_emdash/admin` |
| `npx emdash secrets generate` | Make the encryption key (keep it out of the repo) |
| Env: `EMDASH_SITE_URL`, `EMDASH_ENCRYPTION_KEY`, `PUBLIC_INDEXABLE`, `DATA_DIR`, `IMPORT_ON_FIRST_START=0` | Deploy settings |

## Commands in a converted static site

| Command | Effect |
|---|---|
| `npm run verify` | All parity gates against `baseline/` |
| `npm run verify:proposals` | Gates with `PROPOSALS=on` (approved improvements) |
| `npm run verify:live` | Gates against the staging deploy |
| `npm run baseline` | Freeze the capture into `baseline/` |
| `npm run redirects:build` | Regenerate host rules from `redirects.csv` |
| `npm run review:check` | Visual review result; `review:serve` shows the contact sheets |
| `PUBLIC_INDEXABLE=true` | Production build without `noindex` |

## Run state and setup

| Command | Effect |
|---|---|
| `convert-site/scripts/preflight.mjs` | Which tools are installed and logged in |
| `convert-site/scripts/state.mjs --dir <site> get` | Where a run is: phase, counts, decisions, needs-you list |

Every script prints `--help` with its full options.
