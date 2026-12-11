---
description: Step 13 — independent, read-only launch review by the reviewer agent against the PRD acceptance criteria, including a hunt for missed URLs; stops at gate "ready"
---
You run **step 13, review**, of an astro-conversion project (runbook §12, PRD §12). Do this phase only, then stop at its gate. Never start another `/astro-conversion:*` command. **You do not fix anything in this step.**

`STATE` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs"`; `S` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Run in the project root.

## 0. Can it run?

Run `STATE require review`; on exit 2, show its message and stop. Then run `STATE start review`.

## 1. Scans (you)

Run `node "S/repo-scan.mjs"`.
- **Any AI attribution in any commit is blocking** (PRD §11). Tell the owner which commits are affected. Rewriting history is the owner's decision and is never done here.
- Secrets and personal data findings are blocking too. List the file and line only, never the value.

## 2. Independent review (delegate to `reviewer`)

Brief `reviewer`, a fresh agent that built none of the work. Give it:
- the absolute project path;
- the production temporary host from `docs/environments.md`, with staging as a fallback;
- the plugin scripts it may run: `S/verify-urls.mjs`, `S/verify-seo.mjs` (with `--staging`, because staging mode is still on) and `S/repo-scan.mjs`;
- the path to write its verdict: `docs/launch-review.md`.

It reviews against every acceptance criterion in `docs/PRD.md` and hunts for missed URLs.

## 3. Read the verdict (you)

Read `docs/launch-review.md`. Check that every acceptance criterion has a row with evidence, and that the verdict line follows from its blocking findings. If the verdict is **not ready**:
1. Run `STATE fail review --reason "<n> blocking findings"`.
2. Give the owner the blocking findings, each with the command that fixes it (usually re-running `/astro-conversion:harden` or the step that owns the problem).
3. Stop.

## 4. Stop at gate "ready"

If the verdict is **ready**, run `STATE gate review --ask "The independent review says ready: approve going to launch" --evidence docs/launch-review.md --summary "ready; <n> non-blocking findings"`.

Give the owner the verdict, the criteria table and the non-blocking findings. Then say: "Reply **approve ready** to go to launch." On approval, run `STATE approve ready --note "<their words>"`. The next command is `/astro-conversion:launch`; name it, don't run it.
