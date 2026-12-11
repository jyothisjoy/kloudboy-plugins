# PRD — {{SITE}}

As of {{DATE}}. Moves {{ORIGIN}} to Astro + EmDash on Dokploy with PostgreSQL.

## Summary

{{SUMMARY}}

## Acceptance criteria (the launch review checks these)

1. **URL contract:** every inventory row is 200 or one 301 to a 200 (`verify:urls` 0 failures); WordPress's extra URL variants redirect as the live site did; every old image URL returns 200.
2. **SEO parity:** title, meta description, canonical, robots, Open Graph, Twitter card, article times, JSON-LD types, page language and direction, and hreflang alternates equal the baseline except documented rules (`verify:seo` 0 unexplained). Sitemap = the indexable set; robots.txt correct; no accidental `noindex`; staging mode off in production.
3. **Content fidelity:** migration gates pass; text unchanged except the approved spelling list; no commenter personal data public or in Git.
4. **Look and feel:** owner-approved match to the reference at 1440 / 834 / 390 px; motion restored; no horizontal overflow; focus visible; reduced motion respected.
5. **Accessibility:** axe 0 serious/critical; Lighthouse accessibility ≥ 95.
6. **Performance:** Lighthouse mobile ≥ target on the template set; LCP / CLS / INP and TTFB within target.
7. **Features:** every feature `scope` kept works on staging; analytics only after consent.
8. **Security:** headers and CSP with 0 violations; admin protected; no draft or personal-data leaks; dependency audit clean; no open high finding.
9. **Operations:** health check; rollback proven; backups scheduled and restored once; downtime alerts.
10. **Independent launch review** verdict **ready**, owner-only items done.
11. **No AI attribution** in any commit or PR of this project.

## Background (from preflight)

{{BACKGROUND}}

## Decision log

| Date | Decision | Why |
|---|---|---|
