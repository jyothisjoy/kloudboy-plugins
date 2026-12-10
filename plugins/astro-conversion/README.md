# astro-conversion

Convert a live WordPress site into one of two things:

- **A static Astro site** that is the same site: the same URLs, content, head tags, media and
  redirects, with a design checked pixel by pixel at 390, 768 and 1440 px. It ends in a pull
  request, a noindexed staging deploy on Vercel or Cloudflare Pages, and a launch runbook.
- **An editable EmDash site** for hotels: an Astro CMS on Docker (Dokploy) with the WordPress
  content imported into a fixed hotel content model (offers, rooms, facilities, surroundings,
  pages, blog, site text), in every language, with the Elementor forms imported too.

Drupal, Webflow, Squarespace, Wix and static sites also convert to static Astro, because the
capture reads the rendered HTML ([docs/platforms.md](docs/platforms.md)). The EmDash mode is
WordPress only.

Forked from [ethanplusai/astro-conversion-kit](https://github.com/ethanplusai/astro-conversion-kit)
(MIT). The WordPress MCP read, the EmDash mode and the forms import are Kloudboy's additions.

## Install

```
/plugin marketplace add <this repo's git URL or local path>
/plugin install astro-conversion@kloudboy
```

The scripts need their packages in the plugin folder. The first run installs them
(`npm install` there); then the agent runs `npx playwright install chromium` if the browser is
missing. To check the machine by hand:

```
node skills/convert-site/scripts/preflight.mjs
```

It lists the tools the run needs (Node, git, gh, the hosting CLI, the Playwright browser) and
whether each is installed and logged in. Every script prints `--help`.

## Use

Ask Claude Code to convert the site, or call the skill directly:

```
/astro-conversion:convert-site https://example.com
```

The agent sends **one message of questions**, each with a default (repo, hosting, domain, forms,
test address, tags, redirects, pages to leave out, WordPress MCP). Answer "go" to take every
default. It then runs to the pull request without asking again, and sends one status message
after the plan.

For the editable site, say you want an EmDash site (the team edits its own content). The steps
are in [skills/convert-site/references/emdash.md](skills/convert-site/references/emdash.md).

`/astro-conversion:guide` lists every option: the skills, the intake questions and their
defaults, the capture, MCP and EmDash flags, and the commands in a converted site.

To resume a run that stopped, call `convert-site` again in the site folder: it reads
`.conversion/state.json` and continues from the last phase whose proof holds.

## Skills

| Skill | What it does |
|---|---|
| `convert-site` | The orchestrator: intake, capture, plan, build, gates, visual review, staging, PR. Also `--apply <id>` to apply one suggestion later |
| `capture-site` | Paced, read-only crawl of the live site into `capture/`: HTML, head tags, redirects, links, media, CSS, fonts, feeds, screenshots |
| `parity-gates` | Freezes the capture into `baseline/` and proves the build matches it: routes, redirects, SEO, text, links, media, sitemap, feeds, forms, scripts |
| `visual-review` | Live and new screenshots per template at three widths, pixel diff (0.5 % pass line), computed-style check, contact sheets |
| `suggest-improvements` | What is worth fixing on the converted site, with evidence, effort and risk. Changes nothing |
| `pre-launch` | Gates the launch from the repository: build output, placeholders, redirects, config |
| `launch-audit` | Read-only audit of a live or staging site: indexability, redirects, links, forms, accessibility, performance |
| `post-launch` | Checks the DNS cutover and watches the first 30 days. Read-only |

## How a static conversion runs

1. **Intake.** Preflight, a fingerprint of the platform (at most four requests), the one message.
2. **Capture.** On WordPress with an MCP server set up (below), the MCP is read first. Then the
   crawl: sitemaps, the REST API and links, into `capture/`, plus CSS coverage.
3. **Plan.** Templates, counts, the media decision (in the repo, Vercel Blob or Cloudflare R2),
   and a decision row for every oddity.
4. **Scaffold and baseline.** A new repo with one scaffold commit on `main`; all work on the
   `astro-rebuild` branch. The capture is frozen into `baseline/`.
5. **Build.** Layouts first, then each template from the captured markup, CSS pruned by
   coverage, media at the original paths, forms and third-party scripts carried over by list.
6. **Gates and visual review.** `npm run verify` and the pixel review must pass for every
   template and page.
7. **Pre-launch.** `pre-launch`, a noindexed staging deploy, `launch-audit` on staging,
   `docs/suggestions.md`.
8. **Pull request.** The PR quotes the gate output, every exception and proposal, and every
   "Not covered" section. You merge it and launch from `docs/LAUNCH.md`.

[docs/process.md](docs/process.md) says what each phase produces and what proves it done.

The default build copies the live site, faults included. A difference the static build cannot
avoid is an **exception** you sign off in the PR; an improvement is a **proposal** that ships only
when you approve it.

## The WordPress MCP

When the site runs the WordPress MCP Adapter (`https://<host>/wp-json/mcp/...`) and that server
is set up in Claude Code (`claude mcp list` shows it), the capture reads it before the crawl,
read-only, one call at a time:

- every published post of every public post type, the media library, menus and site settings;
- the redirect plugin's rules (Redirection or Rank Math) and the SEO plugin's fields;
- Polylang translation sets, and Elementor Custom Code with its display conditions.

The posts become extra crawl seeds, so pages the sitemap forgot are not missed, and after the
crawl `wp-mcp-check.mjs` lists what the two views disagree on (pages not captured, redirects
missed, SEO fields that differ, missing hreflang). The credential is read from the MCP config,
never asked for in chat and never written to the capture. If the server is unreachable, the run
notes it and captures without it.

## The EmDash site

`init-emdash.mjs` scaffolds the site from the template and builds the import from the MCP read
(run with `--content`):

- every published post in every language, translations linked, into the hotel collections;
  room amenities, guests, size, bed, booking links and galleries are pulled out of the text;
- menus per location and language, exact-match redirects, SEO fields, site title and tagline;
- every Elementor form (on a page or in a header, footer or popup template) into the EmDash forms
  plugin: fields, required marks, steps, recipients, autoresponder, success message, redirect,
  webhook, honeypot. Email goes out through the SMTP plugin once it is set up in the admin;
- every old URL kept, through `src/emdash-routes.json`.

`emdash-import-report.json` lists what did not carry over and why (regex redirects, unlinked
translations, shortcode forms, reCAPTCHA, forms in layouts to place by hand). Elementor layouts
are not imported: the page templates in `src/` lay out the fields and are rebuilt to match the
site. The site runs from one Docker container with its database and uploads on one volume;
deploy steps for Dokploy are in the reference.

## What it refuses

To run on end-of-life Node; to submit a form or log in on the live site; to write through the
WordPress MCP; to touch DNS, the old host or a hosting dashboard setting; to commit anything but
the scaffold to `main`; to soften a gate or edit `baseline/` to pass. One site per run.

## Requirements

- Node 22.23.4 or newer on the 22 line, or 24.22.1 or newer.
- git; `gh` logged in if you want the repo and PR created for you.
- Playwright's Chromium (`npx playwright install chromium`).
- For staging: a Vercel or Cloudflare account and its CLI logged in. For EmDash: a Docker host
  (Dokploy).
- macOS or Linux. Windows is not supported in this version; WSL may work but is not tested.

## More

[process](docs/process.md), [platforms](docs/platforms.md), [hosting](docs/hosting.md),
[security](docs/security.md), [dependencies](docs/dependencies.md), [FAQ](docs/faq.md).
[AGENTS.md](AGENTS.md) tells an agent which skill to use when.

## Licence

MIT. See [LICENSE](LICENSE).
