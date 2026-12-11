# astro-conversion — implementation plan

As of 11 Dec 2026 · Builds the plugin described in [`PRD.md`](PRD.md), with [`decisions.md`](decisions.md) taking precedence.

Build in slices. Each slice ends with its checks passing and the plugin installing from the local marketplace (`/plugin marketplace add <repo>`, `/plugin install astro-conversion@kloudboy`). Tick a task only when its whole check passes.

Checks used throughout:
- **json**: every JSON file in the plugin parses.
- **state**: `node scripts/state.mjs validate <file>` exits 0 on a good state file, 1 on a bad one.
- **order**: a command run before its prerequisites refuses and names the command to run instead.
- **install**: the plugin installs from the local marketplace and its commands are listed.

## Slice 1 — Skeleton, state, status, sidebar, preflight

| # | Task | Check |
|---|---|---|
| 1.1 | `plugin.json` 0.4.0; marketplace entry bumped to match; description says what v1 does (D13) | json; install |
| 1.2 | `scripts/lib/steps.mjs`: the ordered step list (PRD §6), each step's prerequisites and gate, and `describe(state)` (rows, next command, open gate). No Node imports, so the mod can import it too | `node scripts/state.mjs status` on sample states prints the expected next command |
| 1.3 | `scripts/state.mjs`: `init`, `validate`, `require`, `start`, `finish`, `gate`, `approve`, `fail`, `skip`, `scope`, `status`. Writes only `.astro-conversion/state.json`; no secrets, tokens or file contents | state; order (`require url-decisions` on a fresh state exits 2 with "run /astro-conversion:preflight first") |
| 1.4 | `commands/status.md`: prints `state.mjs status`; records a gate approval when the owner's reply in chat approves it (D15) | Runs in a folder with and without a state file |
| 1.5 | `mod/sidebar.tsx` + `hooks/hooks.json` + `types/index.d.ts`: pane opened at session start; one line when there is no state file; every step's state in words; next command; open gate with evidence path; re-reads the state file when it changes; read-only | `claude plugin validate`; `claude plugin test`; visible in a terminal ≥ 144 columns |
| 1.6 | `agents/builder.md` (Sonnet, least-privilege tools) | Frontmatter parses |
| 1.7 | `scripts/domain-facts.mjs`: A/AAAA, `www` CNAME, MX, SPF/TXT, TLS for apex and `www`, live home page title/canonical/robots/verification meta. Prints JSON | Runs standalone against a public domain |
| 1.8 | `templates/`: project `CLAUDE.md` (no-attribution rule, git rules, read-only WordPress), `.claude/settings.json`, `.gitignore`, `docs/PRD.md` skeleton (acceptance criteria from runbook §15), `docs/inputs.md` (owner inputs tracker) | `settings.json` parses and has empty attribution |
| 1.9 | `commands/preflight.md`: bootstrap (templates, state init), WordPress MCP read-only facts, domain facts, owner inputs requested; ends at the `inputs` gate | Dry run in an empty folder: files written, state validates, sidebar shows preflight "Waiting for your approval" |

## Slice 2 — Scope and inventory

| # | Task | Check |
|---|---|---|
| 2.1 | `commands/scope.md`: one yes/no per optional feature and per metahotels-core content type, each with a one-line cost/benefit; "no" marks the matching `integrate:*` step `skipped` | state; sidebar shows skipped rows |
| 2.2 | `agents/bulk-worker.md`, `agents/architect.md` | Frontmatter parses |
| 2.3 | `scripts/inventory-check.mjs`: completeness (0 missing sitemap URLs, no duplicates, no PII columns) | Sample CSVs pass and fail as expected |
| 2.4 | `scripts/seo-capture.mjs`, `scripts/redirect-probe.mjs` | Run standalone on a public site |
| 2.5 | `commands/inventory.md` | order; Done-when check runs |

## Slice 3 — URL decisions, design reference, brief

| # | Task | Check |
|---|---|---|
| 3.1 | `scripts/url-rules.mjs`: rule table → `new_url`/`action`, `docs/redirects.csv`; flattens chains; reports missing action, missing target, targets not 200, loops | Sample inventory: 301 targets substitute correctly; live-200 variants are not "mirrored"; problems are listed |
| 3.2 | `commands/url-decisions.md` (architect; G1) | order |
| 3.3 | `scripts/lib/browser.mjs` (Chrome/Edge over the DevTools protocol, no dependencies), `scripts/capture-reference.mjs` (screenshots 1440/834/390, computed styles, motion hints, logo/favicon/fonts, side-by-side page) | Ran on a public site: real screenshots, styles and assets; no headless browser left running |
| 3.4 | `commands/design-reference.md` (G2), `commands/brief.md` (G3–G5) | order |

## Slice 4 — Setup and migrate

The distro (`MetaXemdash`, D14) is built to [`distro-contract.md`](distro-contract.md) (D16, proposed) and proved by its own spike (runbook §6.0). Until it has a release tag, `setup` stops with "distro has no release tag".

| # | Task | Check |
|---|---|---|
| 4.1 | `scripts/distro-config.mjs` → `metahotels.config.json`; `state.mjs distro <tag>` | Refuses an incomplete scope; tag format checked |
| 4.2 | `scripts/migrate-extract.mjs` (content area cleaned in a real browser, payloads per the contract), `migrate-media.mjs`, `migrate-verify.mjs` (runbook §7.8 gates) | Ran on public posts: 100 % of words, figures with captions, exact SEO titles; verify catches an injected title fault |
| 4.3 | `commands/setup.md` (distro, local Postgres, staging on Dokploy, sample entries), `commands/migrate.md` (content-review gate) | order; **pilot needed** (distro) |

## Slice 5 — Build and integrate

| # | Task | Check |
|---|---|---|
| 5.1 | `scripts/build-check.mjs`: screenshots 320–1440, overflow, script/CSP errors, failed requests, missing alt, axe when installed; compare page vs reference | Ran against a stand-in site; flags a real 404 |
| 5.2 | `commands/build.md` (G6 per group), `commands/integrate.md` (one checklist per feature) | order; **pilot needed** |

## Slice 6 — Harden, deploy, review, launch, after-launch

| # | Task | Check |
|---|---|---|
| 6.1 | `scripts/verify-urls.mjs`, `scripts/verify-seo.mjs` (with explained-difference rules) | Self-test against a live site: 0 SEO differences; finds a 404 in its sitemap |
| 6.2 | `scripts/repo-scan.mjs`: AI attribution in commits, secrets, personal data (file and line only) | Seeded repo: all three found |
| 6.3 | `agents/reviewer.md` (read-only), commands `harden`, `deploy` (G7), `review` (ready), `launch` (G8), `after-launch` | validate; full state flow from preflight to after-launch passes |

## Slice 7 — Multilingual sites (D17, from the first pilot)

| # | Task | Check |
|---|---|---|
| 7.1 | `lib/html.mjs` reads `<html lang dir>` and hreflang; inventory `lang` column; `verify-seo` compares lang, dir and hreflang (dropped languages excepted) | Live 7-language site against itself: 0 unexplained; a tampered language and hreflang are both caught |
| 7.2 | `state.mjs scope lang:<code>=yes|no|default`; `distro-config` writes `languages` and prefix-free URL patterns | Default cannot be dropped; bad codes refused; Arabic marked rtl |
| 7.3 | `migrate-extract` (`lang`, `translationKey`, `out/<collection>/<lang>/<slug>.json`, `--limit` per language), `migrate-verify` (lang gate, CJK words) | One room in en, ar and zh extracted from the live site, linked to the English path |
| 7.4 | Commands `scope`, `url-decisions`, `migrate`, `build`, `setup`, `preflight`; distro contract §2, §4, §5 | validate; **pilot needed** (distro) |

## Release

1.0.0 when every PRD §12 acceptance criterion passes on one pilot hotel.
