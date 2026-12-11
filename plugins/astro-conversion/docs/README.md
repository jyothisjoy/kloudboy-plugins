# astro-conversion — docs

Planning documents for rebuilding the `astro-conversion` plugin from the WordPress → Astro migration runbook.

| File | What it is |
|---|---|
| [`PRD.md`](PRD.md) | What the plugin does: commands, state file, always-visible sidebar, rules, acceptance criteria, open questions. |
| [`runbook.md`](runbook.md) | Source process: WordPress → Astro + EmDash on Dokploy, v1.1 (11 Dec 2026). The plugin turns this into commands, agents, skills and gates. |
| [`decisions.md`](decisions.md) | Decisions since the runbook, newest first. A decision overrides the runbook. |
| [`metahotels-core-mapping.md`](metahotels-core-mapping.md) | The metahotels-core WordPress plugin (post types, taxonomies, fields, Brevo popups) and where each piece goes in the MetaHotels EmDash distro. |
| [`implementation-plan.md`](implementation-plan.md) | Build order in slices, with a check per task. |
| [`distro-contract.md`](distro-contract.md) | What the plugin expects from the MetaHotels EmDash distro: delivery, config file, npm scripts, import payloads, runtime (D16, D17, D19; met by distro `v2.0.1`). |

Agent rules for this plugin: [`../CLAUDE.md`](../CLAUDE.md).
