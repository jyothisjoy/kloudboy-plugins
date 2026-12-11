---
description: Step 6 — product brief (PRODUCT.md), content rules with the spelling list, and a layout plan per template group; stops at gates G3–G5
---
You run **step 6, brief**, of an astro-conversion project (runbook §5.3–5.5). Do this phase only, then stop at its gate. Never start another `/astro-conversion:*` command.

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`. Run in the project root.

## 0. Can it run?

Run `STATE require brief`. On exit 2, show its message and stop. Then run `STATE start brief`.

## 1. Write the documents (delegate to `architect`)

Brief `architect` with the absolute project path. It reads:
- `docs/PRD.md`, `docs/scope.md` and `docs/current-site-design.md`;
- `docs/url-decisions.md` and `docs/seo-metadata.json`;
- §5.3–5.5 of `${CLAUDE_PLUGIN_ROOT}/docs/runbook.md`;
- `${CLAUDE_PLUGIN_ROOT}/docs/metahotels-core-mapping.md`.

It writes three things.

**`PRODUCT.md`** (gate G3) covers:
- platform, users, purpose and success measures;
- positioning, capabilities and constraints;
- the **brand commitments**: recreate the current look and feel, do not restyle; only accessibility, performance, responsive and consistency fixes without approval; keep name, logo, photos, voice and the listed quirks; copy is the owner's; never invent rooms, offers, prices, awards or reviews;
- evidence on hand, principles, accessibility;
- at most four open questions, each with a recommendation.

Anything not supported by the sources is marked **(assumption)**.

**`docs/content-rules.md`** (gate G5) has:
- the rule "Keep everything as is, except spelling corrections";
- the **spelling list**, built from the live text in `seo-metadata.json` and the pages: exact "current → corrected, where". Borderline items are listed separately and left unchanged.

**`docs/shape-<group>.md`** (gate G4) is one file per group, in this order: `home` (header, footer, home), `content` (the content-type templates in scope), `pages`. Each has the 12 sections of runbook §5.5:
1. brief;
2. page order;
3. header;
4. sections (each at desktop, tablet and mobile, with interaction and accessibility notes);
5. footer;
6. content and CMS fields;
7. images;
8. spelling corrections;
9. visible differences from the live site;
10. build notes;
11. Done when;
12. open questions (at most three).

The shapes follow the rebuild rule: every component is written fresh in Astro (plain CSS + small vanilla JS); nothing from WordPress, Elementor or the theme is imported.

## 2. Verify (you)

Check that each document has its Done-when, and that no document has more than its allowed open questions, each with a recommendation. Spot-check three spelling-list entries against the live page.

## 3. Stop at gates G3–G5

Run `STATE gate brief --ask "Approve PRODUCT.md (G3), the layout plans docs/shape-*.md (G4) and the content rules docs/content-rules.md (G5)" --evidence PRODUCT.md --summary "<n> layout groups, <n> spelling fixes, <n> open questions"`.

Give the owner, in the chat:
- **eight plain-language bullets** for the brief;
- **bullets of what visitors will see** for each layout group, and every visible difference;
- the spelling list;
- the open questions with recommendations.

Then say: "Reply **approve G3-G5** to approve all three, or tell me what to change."

On approval:
1. Record the answers as a dated **Content Decisions** block in `PRODUCT.md` and an **Approved decisions** section at the end of each shape file.
2. Run `STATE approve G3-G5 --note "<their words>"`.

The next command is `/astro-conversion:setup`; name it, don't run it.
