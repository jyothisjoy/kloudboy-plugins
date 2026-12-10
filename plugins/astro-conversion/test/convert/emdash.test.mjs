import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { htmlToPortableText, portableTextToPlain } from '../../skills/convert-site/scripts/lib/portable-text.mjs';
import { extractFields, HOTEL_COLLECTIONS, seedCollection } from '../../skills/convert-site/scripts/lib/emdash-hotel.mjs';
import { buildSeed, localPath, seoFrom } from '../../skills/convert-site/scripts/emdash-seed.mjs';
import { scaffoldEmdash } from '../../skills/convert-site/scripts/init-emdash.mjs';
import { applySeo } from '../../skills/convert-site/templates/emdash/scripts/apply-seo.mjs';
import { applyForms } from '../../skills/convert-site/templates/emdash/scripts/apply-forms.mjs';
import { elementorFormToEmdash, fieldName } from '../../skills/convert-site/scripts/lib/emdash-forms.mjs';

const ORIGIN = 'https://hotel.example.com';
const RESERVED = ['id', 'slug', 'status', 'author_id', 'primary_byline_id', 'created_at', 'updated_at', 'published_at', 'scheduled_at', 'deleted_at', 'version', 'live_revision_id', 'draft_revision_id', 'terms', 'bylines', 'byline'];

const ROOM_HTML = `<p>The Studio Room sleeps up to 4 guests.</p>
<h3>Studio Room</h3><p>A smart space. <a href="https://reservation.example.com/book?room=1">Book Now</a></p>
<img src="https://hotel.example.com/wp-content/uploads/room.webp" alt="Bed">
<h2>Amenities</h2><ul><li>King Bed</li><li>Cable TV</li></ul>
<p>Rooms &amp; Suites</p><h3>Other Rooms</h3><p>Deluxe Room</p>`;
const ROOM_AR = `<h3>غرفة استوديو</h3><p>مساحة ذكية.</p><h2>المرافق</h2><ul><li>سرير كبير</li></ul>`;

function dump() {
  return {
    posts: {
      page: [
        { id: 14, title: 'Home', slug: 'home', link: `${ORIGIN}/`, language: 'en', translations: { en: 14, ar: 15 }, featured_media: 0 },
        { id: 15, title: 'الرئيسية', slug: 'home-ar', link: `${ORIGIN}/ar/`, language: 'ar', translations: { en: 14, ar: 15 } },
        { id: 20, title: 'About &amp; Us', slug: 'about-us', link: `${ORIGIN}/about-us/`, language: 'en', translations: { en: 20 } },
        { id: 21, title: 'Deep', slug: 'deep', link: `${ORIGIN}/parent/deep/`, language: 'en', translations: { en: 21 } },
      ],
      hotel_room: [
        { id: 30, title: 'Studio Room', slug: 'studio-room', link: `${ORIGIN}/room/studio-room/`, language: 'en', translations: { en: 30, ar: 31, es: 33 }, featured_media: 500, excerpt: '<p>Cozy.</p>' },
        { id: 31, title: 'غرفة استوديو', slug: 'studio-room-ar', link: `${ORIGIN}/ar/room/studio-room/`, language: 'ar', translations: { en: 30, ar: 31 } },
        { id: 33, title: 'Estudio', slug: 'studio-room-es', link: `${ORIGIN}/es/room/studio-room/`, language: 'es', translations: { en: 30, es: 33 } },
        { id: 34, title: 'Estudio 2', slug: 'studio-room-es-2', link: `${ORIGIN}/es/room/studio-room-2/`, language: 'es', translations: { en: 30, es: 34 } },
      ],
      offer: [],
    },
    content: { page: { 14: '<h1>Welcome</h1><p>Hello</p>' }, hotel_room: { 30: ROOM_HTML, 31: ROOM_AR } },
    media: [{ attachment_id: 500, url: `${ORIGIN}/wp-content/uploads/room.webp`, alt_text: 'Room photo' }],
    seo: {
      20: { seo: { title: 'About Us | Hotel', description: 'All about us', robots: [] }, effective: { robots: ['index'], canonical_url: `${ORIGIN}/about-us/` } },
      21: { seo: {}, effective: { robots: ['noindex'], title_template: '%title% | Hotel' } },
    },
    redirects: [
      { id: 1, sources: [{ pattern: '/old-room', comparison: 'exact' }], target: `${ORIGIN}/room/studio-room/`, code: 301, enabled: true },
      { id: 2, sources: [{ pattern: '^/tag/.*', comparison: 'regex' }], regex: true, target: `${ORIGIN}/`, code: 301, enabled: true },
      { id: 3, sources: [{ pattern: '/away', comparison: 'exact' }], target: 'https://elsewhere.example.org/', code: 302, enabled: true },
    ],
    menus: [
      { id: 2, name: 'Main AR', slug: 'main-ar', locations: ['primary'], language: { assigned_languages: ['ar'] }, items: [{ title: 'الرئيسية', type: 'post_type', object_id: 15, url: `${ORIGIN}/ar/` }] },
      { id: 1, name: 'Main', slug: 'main', locations: ['primary'], language: { assigned_languages: ['en'] }, items: [
        { title: 'Home', type: 'post_type', object_id: 14, url: `${ORIGIN}/`, children: [{ title: 'Studio', type: 'post_type', object_id: 30, url: `${ORIGIN}/room/studio-room/` }] },
        { title: 'Book', type: 'custom', url: 'https://reservation.example.com/', target: '_blank' },
      ] },
    ],
    languages: { languages: [{ slug: 'en', name: 'English', is_default: true }, { slug: 'ar', name: 'العربية', is_rtl: true }, { slug: 'es', name: 'Español' }], default_language: 'en' },
    settings: { settings: { blogname: 'Example Hotel', blogdescription: 'Stay', page_on_front: '14' } },
    status: null,
    summary: { origin: ORIGIN },
  };
}

test('htmlToPortableText keeps headings, lists, links and images', () => {
  const blocks = htmlToPortableText('<h2>Title</h2><p>Go <a href="/x" target="_blank"><strong>here</strong></a></p><ul><li>One</li></ul><img src="/a.jpg" alt="A"><script>x()</script>', {
    mediaFor: (src, alt) => ({ $media: { url: src, alt } }),
  });
  assert.equal(blocks[0].style, 'h2');
  const link = blocks[1].markDefs[0];
  assert.equal(link.href, '/x');
  assert.ok(blocks[1].children.some((c) => c.marks.includes(link._key) && c.marks.includes('strong')));
  assert.equal(blocks[2].listItem, 'bullet');
  assert.equal(blocks[3]._type, 'image');
  assert.doesNotMatch(portableTextToPlain(blocks), /x\(\)/);
});

test('room extraction: booking link, amenities in any language, facts, cut at "Other rooms"', () => {
  const r = extractFields('rooms', ROOM_HTML, { mediaFor: (u) => ({ $media: { url: u } }), keyPrefix: 'r' });
  assert.equal(r.booking_url, 'https://reservation.example.com/book?room=1');
  assert.deepEqual(r.amenities.map((a) => a.label), ['King Bed', 'Cable TV']);
  assert.equal(r.max_guests, 4);
  assert.equal(r.gallery.length, 1);
  const text = portableTextToPlain(r.body);
  assert.doesNotMatch(text, /Book Now|Other Rooms|Deluxe/);
  const ar = extractFields('rooms', ROOM_AR, { mediaFor: () => null, keyPrefix: 'a' });
  assert.deepEqual(ar.amenities.map((a) => a.label), ['سرير كبير']);
});

test('the hotel model uses no field or collection slug EmDash reserves', () => {
  for (const c of HOTEL_COLLECTIONS) {
    assert.match(c.slug, /^[a-z][a-z0-9_]*$/);
    for (const f of seedCollection(c, '/x/{slug}').fields) assert.ok(!RESERVED.includes(f.slug), `${c.slug}.${f.slug} is reserved`);
  }
});

test('buildSeed: entries, translations after sources, paths, menus, redirects, SEO', () => {
  const { seed, seo, routes, report } = buildSeed({ dump: dump(), origin: ORIGIN });
  assert.equal(seed.defaultLocale, 'en');
  const rooms = seed.content.rooms;
  assert.equal(rooms[0].id, 'rooms:30');
  const ar = rooms.find((e) => e.id === 'rooms:31');
  assert.equal(ar.translationOf, 'rooms:30');
  assert.equal(ar.data.max_guests, 4, 'shared facts come from the source');
  const linked = rooms.filter((e) => e.locale === 'es' && e.translationOf);
  assert.equal(linked.length, 1, 'one translation per language');
  assert.ok(report.review.some((r) => /second es translation/.test(r.note)));
  for (const list of Object.values(seed.content)) {
    const seen = new Set();
    for (const e of list) {
      if (e.translationOf) assert.ok(seen.has(e.translationOf), `${e.id} before its source`);
      seen.add(e.id);
    }
  }
  const home = seed.content.pages.find((e) => e.id === 'pages:14');
  assert.equal(home.slug, 'home');
  assert.equal(seed.content.pages.find((e) => e.id === 'pages:20').data.title, 'About & Us');
  assert.equal(routes.collections.rooms.prefix, '/room/');
  assert.deepEqual(routes.paths['/parent/deep/'], { collection: 'pages', slug: 'deep', locale: 'en' });
  assert.equal(rooms[0].data.featured_image.$media.alt, 'Room photo');

  const en = seed.menus.find((m) => m.locale === 'en');
  const arMenu = seed.menus.find((m) => m.locale === 'ar');
  assert.equal(seed.menus[0].locale, 'en');
  assert.equal(arMenu.translationOf, en.id);
  assert.deepEqual({ type: en.items[0].type, ref: en.items[0].ref }, { type: 'page', ref: 'pages:14' });
  assert.equal(en.items[0].children[0].collection, 'rooms');
  assert.equal(en.items[1].target, '_blank');

  assert.deepEqual(seed.redirects.map((r) => [r.source, r.destination, r.type]), [['/old-room', '/room/studio-room/', 301]]);
  assert.equal(report.redirects.skipped.length, 2);

  const about = seo.find((s) => s.slug === 'about-us');
  assert.equal(about.title, 'About Us | Hotel');
  assert.equal(about.canonical, undefined, 'a canonical equal to the URL is not stored');
  const deep = seo.find((s) => s.slug === 'deep');
  assert.equal(deep.noIndex, true);
  assert.equal(deep.title, undefined, 'templates with variables are not stored');
});

test('localPath and seoFrom', () => {
  assert.equal(localPath('https://www.hotel.example.com/a/', ORIGIN), '/a/');
  assert.equal(localPath('https://other.example.com/a/', ORIGIN), null);
  assert.equal(seoFrom(null, {}), null);
});

test('scaffoldEmdash writes the template and the import, and refuses a busy folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'emdash-'));
  try {
    const site = join(dir, 'hotel.example.com');
    scaffoldEmdash({ dir: site, dump: dump(), origin: ORIGIN });
    for (const f of ['package.json', 'Dockerfile', 'compose.yaml', 'astro.config.mjs', 'seed/seed.json', 'seed/seo.json', 'src/emdash-routes.json', 'src/pages/[...path].astro', 'scripts/start.mjs']) {
      assert.ok(existsSync(join(site, f)), f);
    }
    assert.equal(JSON.parse(readFileSync(join(site, 'package.json'), 'utf8')).name, 'hotel-example-com');
    assert.match(readFileSync(join(site, '.env.example'), 'utf8'), /https:\/\/hotel\.example\.com/);
    assert.throws(() => scaffoldEmdash({ dir: site, dump: dump(), origin: ORIGIN }), /holds other files/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('applySeo writes by slug and language and keeps edited entries', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE ec_pages (id TEXT PRIMARY KEY, slug TEXT, locale TEXT, deleted_at TEXT);
    CREATE TABLE _emdash_seo (collection TEXT, content_id TEXT, seo_title TEXT, seo_description TEXT, seo_image TEXT, seo_canonical TEXT, seo_no_index INTEGER, created_at TEXT, updated_at TEXT, PRIMARY KEY (collection, content_id));
    INSERT INTO ec_pages VALUES ('a', 'about', 'en', NULL), ('b', 'about', 'ar', NULL);`);
  const rows = [
    { collection: 'pages', slug: 'about', locale: 'en', title: 'About', noIndex: true },
    { collection: 'pages', slug: 'about', locale: 'ar', description: 'عن' },
    { collection: 'pages', slug: 'gone', locale: 'en', title: 'x' },
  ];
  assert.deepEqual(applySeo(db, rows), { written: 2, kept: 0, missing: ['pages/en/gone'] });
  assert.equal(db.prepare("SELECT seo_no_index n FROM _emdash_seo WHERE content_id = 'a'").get().n, 1);
  assert.equal(applySeo(db, rows).kept, 2);
  assert.equal(applySeo(db, rows, { force: true }).written, 2);
});

const CONTACT = {
  form_name: 'New Form',
  form_fields: [
    { custom_id: 'name', field_label: 'Name', placeholder: 'Name', width: '50' },
    { custom_id: 'email', field_type: 'email', required: 'true', field_label: 'Email' },
    { custom_id: 'topic', field_type: 'select', field_label: 'Topic', field_options: 'Rooms|rooms\nEvents' },
    { custom_id: 'message', field_type: 'textarea', field_label: 'Message' },
    { custom_id: 'field_b8', field_type: 'honeypot', field_label: 'Website' },
    { custom_id: 'field_74', field_type: 'recaptcha_v3', field_label: 'Captcha' },
  ],
  button_text: 'Send',
  success_message: 'Thanks!',
  submit_actions: ['save-to-database', 'email', 'email2', 'redirect', 'mailchimp'],
  email_to: 'info@example.com, desk@example.com',
  email_to_bcc: 'audit@example.com',
  email_to_2: '[field id="email"]',
  email_subject_2: 'We got your message',
  email_content_2: 'Dear guest,<br>we will reply soon. [all-fields]',
  redirect_to: '/thank-you/',
};

test('elementorFormToEmdash maps fields, recipients, the confirmation email and the redirect', () => {
  const { definition: d, notes } = elementorFormToEmdash(CONTACT, { name: 'Contact form', slug: 'contact-us', origin: ORIGIN });
  assert.deepEqual(d.pages[0].fields.map((f) => [f.name, f.type, f.required, f.width]), [
    ['name', 'text', false, 'half'], ['email', 'email', true, 'full'], ['topic', 'select', false, 'full'], ['message', 'textarea', false, 'full'],
  ]);
  assert.deepEqual(d.pages[0].fields[2].options, [{ label: 'Rooms', value: 'rooms' }, { label: 'Events', value: 'Events' }]);
  assert.deepEqual(d.settings.notifyEmails, ['info@example.com', 'desk@example.com', 'audit@example.com']);
  assert.deepEqual(d.settings.autoresponder, { subject: 'We got your message', body: 'Dear guest,\nwe will reply soon.' });
  assert.equal(d.settings.redirectUrl, `${ORIGIN}/thank-you/`);
  assert.equal(d.settings.submitLabel, 'Send');
  assert.equal(d.settings.confirmationMessage, 'Thanks!');
  assert.equal(d.settings.spamProtection, 'honeypot');
  assert.ok(notes.some((n) => /reCAPTCHA/.test(n)) && notes.some((n) => /mailchimp/.test(n)));
});

test('elementorFormToEmdash: steps become pages, a second email to a fixed address is one more recipient', () => {
  const { definition: d } = elementorFormToEmdash({
    form_fields: [
      { custom_id: 'a', field_label: 'A' }, { field_type: 'step', field_label: 'Details' }, { custom_id: 'b', field_type: 'acceptance', acceptance_text: 'I agree', required: 'true' },
    ],
    email_to: 'not an address', email_to_2: 'ops@example.com', submit_actions: ['email', 'email2'],
  }, { name: 'X', slug: 'x', origin: ORIGIN });
  assert.equal(d.pages.length, 2);
  assert.equal(d.pages[1].title, 'Details');
  assert.deepEqual(d.pages[1].fields[0], { id: 'b', type: 'checkbox', label: 'I agree', name: 'b', required: true, width: 'full' });
  assert.deepEqual(d.settings.notifyEmails, ['ops@example.com']);
  assert.equal(d.settings.nextLabel, 'Next');
  assert.equal(elementorFormToEmdash({ form_fields: [{ field_type: 'html' }] }, { name: 'Y', slug: 'y', origin: ORIGIN }).definition, null);
  const used = new Set();
  assert.deepEqual([fieldName('1st name', used), fieldName('name', used), fieldName('name', used), fieldName('', used)], ['st_name', 'name', 'name_2', 'field']);
});

test('buildSeed puts a page form into the page body and lists a footer form for the layout', () => {
  const d = dump();
  d.forms = { forms: [
    { post_id: 20, element_id: 'e1', settings: CONTACT },
    { post_id: 15, element_id: 'e2', settings: { ...CONTACT, form_name: 'Contact' } },
    { post_id: 900, element_id: 'e3', template_title: 'Footer', template_type: 'footer', settings: { form_name: 'Newsletter', form_fields: [{ custom_id: 'email', field_type: 'email', field_label: 'Email' }] } },
  ], unsupported: [{ post_id: 21, widget_type: 'shortcode', reason: 'a shortcode form plugin' }] };
  const { seed, forms, report } = buildSeed({ dump: d, origin: ORIGIN });
  assert.deepEqual(forms.map((f) => [f.id, f.data.name]), [['about-us', 'About & Us form'], ['contact-ar', 'Contact (ar)'], ['newsletter', 'Newsletter']]);
  const about = seed.content.pages.find((e) => e.slug === 'about-us');
  assert.deepEqual(about.data.body.at(-1), { _type: 'emdash-form', _key: 'form-e1', formId: 'about-us' });
  assert.equal(report.forms.imported, 3);
  assert.equal(report.forms.onPages, 2);
  assert.deepEqual(report.forms.inLayouts.map((l) => l.form), ['newsletter']);
  assert.equal(report.forms.unsupported.length, 1);
});

test('applyForms writes each form once and keeps forms already there', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE _plugin_storage (plugin_id TEXT, collection TEXT, id TEXT, data TEXT, created_at TEXT, updated_at TEXT, revision TEXT DEFAULT '0', PRIMARY KEY (plugin_id, collection, id));
    INSERT INTO _plugin_storage (plugin_id, collection, id, data) VALUES ('emdash-forms', 'forms', '01EDITED', '{"slug":"newsletter"}');`);
  const forms = [{ id: 'contact-us', data: { slug: 'contact-us', name: 'Contact' } }, { id: 'newsletter', data: { slug: 'newsletter', name: 'N' } }];
  assert.deepEqual(applyForms(db, forms), { written: 1, kept: 1 });
  assert.deepEqual(applyForms(db, forms), { written: 0, kept: 2 });
  assert.equal(JSON.parse(db.prepare("SELECT data FROM _plugin_storage WHERE id = 'contact-us'").get().data).name, 'Contact');
});

test('the template pins its dependencies exactly', () => {
  const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../skills/convert-site/templates/emdash/package.json'), 'utf8'));
  for (const [name, v] of Object.entries(pkg.dependencies)) assert.match(v, /^\d+\.\d+\.\d+$/, name);
});
