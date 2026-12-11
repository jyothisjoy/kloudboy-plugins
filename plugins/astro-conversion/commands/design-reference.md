---
description: Step 5 — capture the live design (screenshots at 1440/834/390, computed styles, assets, motion inventory) and a side-by-side review page; stops at gate G2
---
You run **step 5, design-reference**, of an astro-conversion project (runbook §5.1, 5.2, 5.6). Do this phase only, then stop at its gate. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`. Run in the project root.

## 0. Can it run?

Run `STATE require design-reference`. On exit 2, show its message and stop. Then run `STATE start design-reference`. Node 22+ and Chrome or Edge are required (`node --version`); if either is missing, say so and stop.

## 1. Pick one page per template

From `docs/url-inventory.csv` (kept rows), pick one representative URL per template. Cover home, a page, a post, and the blog index, plus one single entry and one archive of each in-scope content type in `docs/scope.md` (room, offer, facility…). Add contact and any page with a form, popup or booking bar. Name each page in short kebab-case.

## 2. Capture (delegate to `builder`)

Brief `builder` with the absolute project path. It runs:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/capture-reference.mjs" --pages "home=<full URL>,room=<full URL>,…"`

Give pages as **full URLs**: Git Bash rewrites arguments that start with `/`. The script writes:
- `docs/reference/screenshots/`;
- `computed-styles.json` and `motion-hints.json`;
- `assets/` (logo, favicon, font files);
- `side-by-side.html`.

`builder` also measures the **motion** of the live site in a real browser (runbook §5.6). It hovers links, buttons and cards, scrolls through each template at desktop and mobile, and opens menus, sliders, accordions and popups. `motion-hints.json` says what to look for (libraries, Elementor entrance animations, transitions, keyframes). It records one row per effect: what moves, distance, duration, easing, stagger, trigger, and how reliable the observation is. Headless Chrome may not run some theme animations; say so.

## 3. Write the reference (delegate to `architect`)

Brief `architect` to write `docs/current-site-design.md` from those files. It has these sections:

1. Overall character
2. Colour (token, value, where used, source)
3. Typography (role, family, size/line-height, weight, extras, source)
4. Layout and spacing (container, breakpoints, header, section rhythm, grids)
5. Components
6. Imagery and graphics
7. **Motion** (the measured table)
8. Known quirks: **preserve** vs **fix**
9. URL patterns observed
10. Open details

Every value is marked **exact** (computed CSS) or **estimate** (from a screenshot). Where the Elementor kit and the live page differ, **follow the live page**. Fonts will be self-hosted (no Google Fonts requests).

## 4. Verify (you)

Open three screenshots yourself (one per width) and check they show the real page, not an error, a cookie wall or a bot challenge. Check that `side-by-side.html` lists every page. **Done when**: a screenshot exists for every page at all three widths; `computed-styles.json`, `motion-hints.json` and `current-site-design.md` exist; the motion table has at least one row per template, or says "no motion found" for it.

## 5. Stop at gate G2

Run `STATE gate design-reference --ask "Open docs/reference/side-by-side.html: does the saved reference match the live site?" --evidence docs/reference/side-by-side.html --summary "<n> pages × 3 widths; <n> motion effects"`.

Tell the owner to open `docs/reference/side-by-side.html` in a browser. Never ask them to judge the Markdown file. If the site refuses framing, the page links to the live site instead. Ask: "Reply **approve G2** if it matches, or tell me what differs." On approval, run `STATE approve G2 --note "<their words>"`. The next command is `/astro-conversion:brief`; name it, don't run it.
