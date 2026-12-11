# CLAUDE.md — astro-conversion plugin

This plugin moves hotel WordPress/Elementor sites to **Astro + EmDash on Dokploy with PostgreSQL**, one command per phase, with a status sidebar always visible. The repo-level [`../../CLAUDE.md`](../../CLAUDE.md) also applies; where they differ for this plugin, this file wins.

## Read first

1. [`docs/PRD.md`](docs/PRD.md) — what the plugin does: commands, state file, sidebar, rules. Build to the PRD; do not add scope it does not describe.
2. [`docs/decisions.md`](docs/decisions.md) — decisions since the PRD, newest first. A decision here overrides the PRD and the runbook.
3. [`docs/runbook.md`](docs/runbook.md) — the proven process the commands automate. Follow its checks; the PRD and decisions override its tool choices (e.g. PostgreSQL, not SQLite).
4. [`docs/metahotels-core-mapping.md`](docs/metahotels-core-mapping.md) — the hotel content model and integrations the distro must match.
5. [`docs/README.md`](docs/README.md) — index of everything in `docs/`.

If the docs and the code disagree, stop and ask which one is right. Do not silently "fix" either. If something is not covered, **ask before assuming**.

## Git and GitHub (strict)

- **Never add Claude as a contributor or co-author.** No `Co-Authored-By: Claude …` trailer, no "🤖 Generated with Claude Code" line, no `Claude-Session:` line, no AI attribution of any kind in commit messages, PR titles or descriptions, release notes, tags or code comments. Commits are authored by the repo owner only.
- This is enforced by [`../../.claude/settings.json`](../../.claude/settings.json) (`attribution` empty). Do not remove or override that setting.
- Do not change `git config user.name` / `user.email`.
- Do not commit, push or tag unless asked. Never force-push `main`.
- Never commit secrets, `.env` files, MCP credentials or commenter personal data.

## How to work (Karpathy guidelines)

Adapted from [forrestchang/andrej-karpathy-skills](https://github.com/forrestchang/andrej-karpathy-skills) (MIT). They favour care over speed; for trivial changes use judgment.

### 1. Think before coding
- State your assumptions before you implement. If you are unsure, ask instead of guessing.
- If a request can be read more than one way, lay out the readings; don't pick one silently.
- If a simpler approach exists, say so. Push back when it's warranted.
- If something is unclear, stop, name exactly what is confusing, and ask.

### 2. Simplicity first
- Write the least code that solves the problem. Nothing speculative.
- No features, options or configurability beyond what the PRD specifies.
- No abstractions for code used once; no error handling for cases that cannot happen.
- Would a senior engineer call it overcomplicated? Then simplify.

### 3. Surgical changes
- Touch only what the task needs. Don't reformat, rename or "improve" neighbouring code.
- Match the existing style. Mention unrelated problems; don't fix them unasked.
- Clean up only your own mess. Every changed line traces back to the request.

### 4. Goal-driven execution
- Turn each task into a checkable goal before starting, and state a short plan: `1. <step> → verify: <check>`.
- Don't call something done until its check passes. In this plugin the checks are: JSON files parse, scripts run standalone with sample input, the state file validates, commands refuse to run out of order, and the plugin installs from the local marketplace.

## Rules for this plugin

- **Rebuild, don't copy** (PRD §4.6): write every component fresh in Astro from the reference; never import WordPress, Elementor or theme CSS/JS. Only the owner's assets and required vendor scripts are reused.
- **One command = one phase, then stop at its gate** (PRD §6, D7). A command never starts another command.
- **The state file is the only source of truth for progress** (`.astro-conversion/state.json`, PRD §7). Commands write it; the sidebar and `status` only read it.
- **The sidebar is always visible** in a converted project (PRD §8). Never make it opt-in.
- **WordPress MCP: read-only tools only**, one call at a time, credentials never printed or written (D11).
- **Nothing irreversible without the owner:** DNS, secrets, publishing, deleting, writing to the live site.
- **Projects get the same no-attribution rule** (PRD §11): `preflight` writes it into every project it bootstraps.
- Agents use least-privilege `tools:`; `reviewer` is read-only and never reviews work it built.
- Windows first: Node scripts, `path.join`, no bash-only syntax in commands or hooks.
- Versions: bump `plugins/astro-conversion/.claude-plugin/plugin.json` and the repo's `.claude-plugin/marketplace.json` together.
