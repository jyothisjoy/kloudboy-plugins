# CLAUDE.md — {{SITE}}

This project moves {{ORIGIN}} (WordPress/Elementor) to Astro + EmDash on Dokploy with PostgreSQL, using the `astro-conversion` plugin. Progress lives in `.astro-conversion/state.json`; `/astro-conversion:status` shows it and the next command.

## Read first

1. `docs/PRD.md`: goals, acceptance criteria, decision log.
2. `docs/inputs.md`: what the owner has provided and what is still missing.

## Git (strict)

- **No AI attribution anywhere:** no `Co-Authored-By`, "Generated with" or session lines in commits, PR titles or descriptions, tags or code comments. `.claude/settings.json` keeps `attribution` empty; do not change it.
- Commit only when the owner asks. Never force-push `main`.
- Never commit secrets, `.env` files, MCP credentials or commenters' personal data.

## Rules

- **One command, one phase:** each `/astro-conversion:*` command stops at its gate. Never start the next command yourself.
- **Gates are the owner's:** a gate is approved only by the owner's reply in the chat. Record it with the plugin's `state.mjs approve <gate>`; a reply asking for changes is not an approval.
- **Search rankings first:** every old URL answers 200 or one 301 to a 200; titles, descriptions, canonicals, Open Graph and structured data match the old site unless the owner approved a difference.
- **The look stays the same** unless the owner approves a change. Rebuild every component in Astro from the reference; never import WordPress, Elementor or theme CSS/JS.
- **The owner's content stays the owner's:** spelling fixes only, from a list the owner approves.
- **WordPress is read-only:** use only the read tools of the site's WordPress MCP, one call at a time. Never print or write its credentials.
- **Nothing irreversible without the owner:** DNS, secrets, publishing, deleting. The owner enters secrets; never ask for them in chat.
- **Verify, don't trust:** re-run a sub-agent's checks before reporting them as passed.
- Kill only processes you started.
