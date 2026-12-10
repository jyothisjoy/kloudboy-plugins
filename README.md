# kloudboy-plugins

Kloudboy's private Claude Code plugin marketplace.

| Plugin | What it does |
| --- | --- |
| [factory](plugins/factory/README.md) | Software factory: spec → plan → build → test → review, with gates and a dashboard |
| [astro-conversion](plugins/astro-conversion/README.md) | WordPress → Astro conversion with parity gates, reading each site's WordPress MCP; or an editable EmDash hotel site with the content imported, for Dokploy |

## Install

```
/plugin marketplace add <this repo's git URL or local path>
/plugin install factory@kloudboy
```

Then, in each project: `/factory:init`.

For astro-conversion: `/plugin install astro-conversion@kloudboy`. Its scripts need Node 22.23.4+
or 24.22.1+ and their packages: the first run installs them into the plugin folder
(`npm install`). It is a fork of [ethanplusai/astro-conversion-kit](https://github.com/ethanplusai/astro-conversion-kit)
(MIT); work on it in its own clone, run its `npm test` and `npm run hygiene`, then copy the
committed files here with `git archive HEAD`.

Working on this repo? Read [CLAUDE.md](CLAUDE.md) and [docs/PRD.md](docs/PRD.md) first.
