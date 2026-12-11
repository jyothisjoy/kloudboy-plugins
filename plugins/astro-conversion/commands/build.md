---
description: Step 9 — build one template group (home, content or pages) fresh in Astro from its approved layout plan, check it in a real browser against the design reference, and stop at gate G6 for that group
argument-hint: home | content | pages
---
You run **step 9, build $ARGUMENTS**, of an astro-conversion project (runbook §8). Build **one** group, then stop at its gate. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`; `S` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run in the project root.

## 0. Can it run?

The group must be one of `home`, `content`, `pages`, built in that order. If `$ARGUMENTS` is empty or anything else, say so and stop. Run `STATE require build:$ARGUMENTS`; on exit 2, show its message and stop. Then run `STATE start build:$ARGUMENTS`.

## 1. Build (delegate to `builder`)

Brief `builder` with the absolute project path and these inputs:
- `docs/shape-$ARGUMENTS.md`, including its **Approved decisions** section;
- `docs/current-site-design.md`, `docs/reference/computed-styles.json` and `docs/reference/motion-hints.json`;
- `PRODUCT.md` and `docs/content-rules.md`;
- `docs/url-decisions.md`, for the pages that must exist;
- runbook §8.2–8.3 (`${CLAUDE_PLUGIN_ROOT}/docs/runbook.md`).

The rules it follows:
- **Rebuild, don't copy** (PRD §4.6). Every template and component is written fresh as Astro components with plain CSS and small vanilla JS.
  - Never import or paste WordPress, Elementor or theme CSS, JS or markup.
  - The only things reused are the owner's assets (images, logo, SVGs, self-hosted fonts) and vendor scripts that must run unchanged.
- Work inside the distro's theme structure. CSS layers go `tokens → global → chrome → home → content → pages → forms → motion`. Every value is traceable to the design reference; no one-off inline styles.
- Content comes from EmDash (`getEmDashCollection` / `getEmDashEntry`). The `<title>` is the stored SEO title, exactly.
- Listings contain real links to every entry. Nothing is hidden without JavaScript. The page has:
  - a skip link and visible focus;
  - `aria-expanded` on toggles, and Esc to close;
  - `prefers-reduced-motion`;
  - 44 px tap targets;
  - responsive `srcset` on every image, including body images.
- Motion follows the measured table in `current-site-design.md`, with the same timings and easing. Entrance animations never hide content on first paint.
- Only the visible differences listed in the shape file are allowed. Add no new sections, change no wording, and don't restyle.

`builder` runs `npm run build` until there are 0 errors and 0 warnings. It never commits.

## 2. Check (delegate to `bulk-worker`, then you)

Pick the pages of this group, using the **same page names** as in `design-reference` so the compare page pairs them:
- **home**: home plus one ordinary page, for the header and footer;
- **content**: one entry and one archive per content type;
- **pages**: every remaining page, plus the 404 page.

On a multilingual site (D17) every group also takes the same pages in one right-to-left language, if one is kept, and one other language, with the suffix `-<lang>` (e.g. `home-ar`): check the direction, the language switcher and that text does not overflow.

Start the local server. `bulk-worker` runs:

`node "S/build-check.mjs" --group $ARGUMENTS --base http://localhost:4321 --pages "<name>=<path>,…"`

Then you run it again yourself and open three of its screenshots, one per width, beside the reference. Fix with `builder` until:
- `build-check` exits 0: no horizontal overflow at 320/390/834/1440, no script or CSP errors, no failed requests, no image without alt, and axe has 0 serious or critical issues (install `axe-core` as a dev dependency of the project if it is missing);
- the build is clean;
- the only differences from the reference are those the shape file lists;
- keyboard, JavaScript-off and reduced-motion checks pass on one page.

Deploy the group to staging (push after the owner's yes, then let Dokploy deploy). Run `build-check` against `https://<staging>` from `docs/environments.md`.

## 3. Stop at gate G6-$ARGUMENTS

Run `STATE gate build:$ARGUMENTS --ask "Compare docs/build/$ARGUMENTS/compare.html and the staging site with the live site" --evidence docs/build/$ARGUMENTS/compare.html --summary "<n> pages × 4 widths, 0 check failures"`.

Tell the owner:
- to open `docs/build/$ARGUMENTS/compare.html`;
- to click through staging beside the live site;
- the list of intended visible differences.

Then say: "Reply **approve G6-$ARGUMENTS** to approve, or tell me what differs." On approval, run `STATE approve G6-$ARGUMENTS --note "<their words>"`. Name the next command (the next group, or `/astro-conversion:integrate <first scoped feature>` after `pages`); don't run it.
