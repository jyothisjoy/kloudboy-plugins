# metahotels-core → MetaHotels EmDash distro

What the **metahotels-core** WordPress plugin does today, and where each piece goes in the EmDash distro (decision D9).

| | |
|---|---|
| Source | `github.com/jyothisjoy/metahotels-core-wp-plugin`, version 2.9.8.9 (read 11 Dec 2026) |
| Rule | Mirror the post types, taxonomies, URL slugs and field names **1:1**, so the WordPress import maps without guessing and every old URL keeps working |
| Labels | **[KNOWN]** read from the plugin code · **[PROPOSED]** our suggested EmDash equivalent · **[VERIFY]** needs a spike or the owner |

---

## 1. Content types (9) [KNOWN]

Every post type supports title, body, featured image, excerpt, author and custom fields. All are public. Sites switch each post type on or off in *MetaHotels Settings* (`metahotels_enable_<type>`), so not every hotel uses all nine.

| WP post type | Label | URL slug (`/slug/{entry}/`) | Archive | Hierarchical | Taxonomies | Custom fields (meta key → meaning) |
|---|---|---|---|---|---|---|
| `hotel` | Hotels | `hotel` | yes | no | `hotel_type`, `star_rating`, `country` | — |
| `hotel_room` | Hotel Rooms | `room` | yes | no | `hotel_category` | `_room_occupancy_adults` (int), `_room_occupancy_kids` (int), `_room_max_occupancy` (int), `_room_count` (int), `_room_area` (text), `_selected_hotel` (hotel ID) |
| `offer` | Offers | `offer` (WP default) | yes | no | `offer_category`, `offer_tag` | `_timings_meta_key`, `_menu_url_meta_key` (URL), `_offer_url_meta_key` (URL), `_offer_terms_meta_key` (rich text), `_offer_includes_meta_key` (rich text), `_offer_excludes_meta_key` (rich text). Also supports revisions |
| `facility` | Facilities | `facility` | yes | **yes** (+ page order) | `hotel_facility` | `_selected_hotel` (hotel ID) |
| `hotel_surrounding` | Hotel Surroundings | `nearby` | **no** | no | `surroundings_category` | `_surrounding_address`, `_surrounding_distance`, `_surrounding_travel_options`, `_surrounding_map_link`, `_surrounding_opening_hours`, `_surrounding_phone`, `_surrounding_website`, `_surrounding_email` |
| `destination` | Destinations | `destination` | yes | **yes** | `region`, `country` | — |
| `restaurant` | Restaurants | `restaurant` | yes | no | — | — |
| `meeting` | Meetings | `meeting` | yes | no | — | — |
| `career` | Careers | `career` | yes | no | `career_category` | — |

**[VERIFY]** the slug args for `hotel`, `facility`, `restaurant`, `meeting` are multi-line arrays in the code; confirm `with_front` and the exact slug per live site in the URL inventory (Phase 1), since sites may override them.

## 2. Taxonomies (11) [KNOWN]

| Taxonomy | On | URL slug | Hierarchical |
|---|---|---|---|
| `hotel_type` | hotel | `hotel-type` | yes |
| `star_rating` | hotel | `star-rating` | yes |
| `country` | hotel, destination | `country` | yes |
| `region` | destination | `region` | yes |
| `hotel_category` | hotel_room | `hotel-category` | yes |
| `offer_category` | offer | `offer-category` | yes |
| `offer_tag` | offer | `offer-tag` | no |
| `hotel_facility` | facility | `hotel-facility` | yes |
| `surroundings_category` | hotel_surrounding | `surroundings-category` | yes |
| `career_category` | career | `career-category` | yes |
| (core) `category`, `post_tag` | post | WP default | — |

## 3. Distro content model [PROPOSED]

- One EmDash collection per post type, **same slug as the WP post type** where EmDash allows it (collection slugs are permanent): `hotels`, `rooms`, `offers`, `facilities`, `surroundings`, `destinations`, `restaurants`, `meetings`, `careers`, plus `posts` and `pages`.
- `urlPattern` = the WP rewrite slug (`/room/{slug}`, `/nearby/{slug}`, …). Hierarchical types (`facility`, `destination`) need parent paths **[VERIFY]** whether EmDash supports nested slugs; otherwise a parent reference field + a route.
- Fields keep the meta key without the leading underscore and without `_meta_key` (`room_occupancy_adults`, `offer_terms`, `surrounding_map_link`…). The importer maps the old key → new field explicitly.
- `_selected_hotel` → a **reference field** to `hotels`.
- `offer_terms`, `offer_includes`, `offer_excludes` → rich text (cleaned HTML, D3).
- Per-site on/off for each type: seed all collections; hide unused ones from the admin per site **[VERIFY]** how EmDash hides a collection.
- The blog prefix (§4, `metahotels_post_slug`) → posts `urlPattern` = `/{prefix}/{slug}` per site.
- Schema changes across many hotel databases need **versioned migrations** in the distro, not just a seed (a seed only applies to a fresh database) **[VERIFY]** EmDash schema migration mechanism.

## 4. Other plugin features [KNOWN] → distro [PROPOSED]

| Feature (file) | What it does | In the distro |
|---|---|---|
| Blog permalink prefix (`post-slug.php`) | Puts `/blog/` (configurable, may be nested) in front of post URLs only; 301s unprefixed post URLs | Posts `urlPattern` per site + redirects for the unprefixed form |
| Disable comments (`plugin-settings.php`) | Site-wide switch | Comments off unless D8 says otherwise |
| Video background (`vbg-elementor.php`, `vbg.js`, ~2,400 lines) | Elementor section video backgrounds | Hero/section component with video; rebuild, not port |
| Hero preload (`hero-preload.php`) | Preloads the hero image for LCP | Built into the hero component |
| Entrance first paint (`entrance-first-paint.php`) | Avoids entrance animations hiding content on first paint | CSS rule in the motion layer (runbook §5.6: nothing hidden without JS) |
| Popup dialog CSS (`popup-dialog-css.php`) | Loads Elementor's dialog CSS with the page so popups don't shift layout or scroll to the footer | Popup component is `position: fixed` from the first frame (lesson kept) |
| Room dynamic tags (`room-elementor-tags.php`) | Elementor tags for room fields | Template fields; no Elementor |
| Update checker (`plugin-update-checker`) | Updates from GitHub | Not needed: distro updates via npm/git |

## 5. Popups + Brevo sign-up [KNOWN] → [PROPOSED]

**Today:** an Elementor popup (triggers set in Elementor) contains the `[brevo_form]` shortcode. The form collects **email + WhatsApp number with country calling code**, then the server:

- verifies **reCAPTCHA v3** (site key, secret, score threshold; optional lazy loading),
- prefills the calling code from the visitor's IP via **ipapi.com** (server-side, API key; optional lazy lookup; default country fallback),
- validates the WhatsApp number,
- creates or updates the **Brevo contact** (`/v3/contacts`) with attributes, adds it to the selected **lists**,
- optionally sends a **transactional** email (sender name/email),
- sets a **signed cookie** (HMAC with the site key) so the visitor is recognised afterwards.

Settings: Brevo API key, lists, senders, reCAPTCHA keys/threshold, default country, ipapi key, transactional on/off, debug mode.

**Distro [PROPOSED]:**

- **Popups collection** (editor-managed): content, which form, trigger (delay, scroll %, exit intent, click), pages it shows on, frequency (once per session/days), devices. Rendered as a native `<dialog>`, fixed from the first frame, accessible, never blocks content without JS.
- **Brevo sign-up** as a distro server route (or an EmDash plugin with a submit hook **[VERIFY]**): same fields and flow, secrets stored in EmDash settings (encrypted) or Dokploy env, never in the browser.
- reCAPTCHA v3 kept (or swapped for Turnstile/hCaptcha **[VERIFY with owner]**); loaded only when a form is used (runbook pitfall 21); challenge inside the popup (pitfall 31).
- ipapi lookup stays server-side and lazy.
- Old popup cookie names honoured so returning visitors aren't shown the popup again **[VERIFY]**.

## 6. Mirai booking engine [VERIFY — owner input needed]

Not in metahotels-core: embedded per site (theme, Elementor HTML widget or header scripts). Need from the owner:

1. Where it lives on a typical site (header search bar, room pages "Book now", a booking page) and the exact embed code (script URL, IDs, config).
2. Whether any server-side call is involved (API keys) or it is purely client-side.
3. Per-room / per-offer deep links (does each room/offer carry a Mirai room or rate code?) → becomes a field on `rooms`/`offers`.
4. Tracking: GA4 / ecommerce / cross-domain linking requirements.

Distro [PROPOSED]: a booking-engine setting (hotel ID, locale, currency), a booking bar component, and per-room/offer booking codes; CSP allow-list for Mirai's domains; consent rules if it sets cookies.

## 7. 123compare [VERIFY — owner input needed]

Not in metahotels-core. Need from the owner: the embed code, where it shows (booking bar, room pages), whether it needs the Mirai context (dates, room) to work, any API keys, and cookie/consent behaviour.

Distro [PROPOSED]: a setting + component loaded only where it is shown, sharing the booking bar's context.

## 8. Forms [KNOWN] → [PROPOSED]

- The EmDash **Forms** plugin (first-party, `packages/plugins/forms`) is required in the distro for contact/enquiry forms: submissions stored in the admin, notifications.
- The Brevo sign-up (§5) is a separate, custom feature unless Forms can call a submit hook that does the Brevo upsert **[VERIFY]**.
- Email delivery for Forms notifications needs an EmDash email provider; check each hotel's mail (MX) before choosing (runbook §3.2).
