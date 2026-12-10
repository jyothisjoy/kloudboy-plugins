// The hotel content model for an EmDash backend, shared by every hotel site: the collections an
// editor works in (rooms, offers, facilities, surroundings, pages, blog posts, site text), which
// WordPress post type feeds each one, and the extraction that turns a room's or an offer's
// WordPress content (often the HTML fallback of an Elementor layout) into fields.
import { htmlToPortableText, portableTextToPlain } from './portable-text.mjs';

const f = (slug, label, type, extra = {}) => ({ slug, label, type, ...extra });
const TITLE = f('title', 'Title', 'string', { required: true, searchable: true });
const EXCERPT = f('excerpt', 'Short description', 'text', { searchable: true, options: { rows: 3 } });
const IMAGE = f('featured_image', 'Main image', 'image');
const BODY = f('body', 'Text', 'portableText', { searchable: true });
const ORDER = f('sort_order', 'Order', 'integer', { translatable: false, defaultValue: 0 });
const BOOKING = f('booking_url', 'Booking link', 'url');
const GALLERY = f('gallery', 'Gallery', 'repeater', {
  validation: { subFields: [{ slug: 'image', label: 'Image', type: 'image' }], maxItems: 40 },
});
const SUPPORTS = ['drafts', 'revisions', 'preview', 'search', 'seo'];

// Collections in admin order. `wp` lists the WordPress post types imported into each.
export const HOTEL_COLLECTIONS = [
  {
    slug: 'offers', label: 'Offers', labelSingular: 'Offer', icon: 'tag', wp: ['offer', 'offers', 'special_offer', 'package'],
    admin: { listColumns: ['valid_until'] }, dateField: 'valid_until',
    fields: [TITLE, EXCERPT, IMAGE,
      f('discount_label', 'Discount label', 'string', { options: { placeholder: 'e.g. 20% off' } }),
      f('promo_code', 'Promo code', 'string', { translatable: false }),
      f('valid_from', 'Valid from', 'datetime', { translatable: false }),
      f('valid_until', 'Valid until', 'datetime', { translatable: false, indexed: true }),
      BOOKING, BODY, f('conditions', 'Terms and conditions', 'portableText'), ORDER],
  },
  {
    slug: 'rooms', label: 'Rooms', labelSingular: 'Room', icon: 'bed', wp: ['hotel_room', 'room', 'rooms', 'accommodation'],
    admin: { listColumns: ['max_guests'] },
    fields: [TITLE, EXCERPT, IMAGE, GALLERY,
      f('max_guests', 'Maximum guests', 'integer', { translatable: false, validation: { min: 1, max: 20 } }),
      f('size', 'Size', 'string', { options: { placeholder: 'e.g. 32 m²' } }),
      f('bed_type', 'Beds', 'string'),
      f('amenities', 'Amenities', 'repeater', { validation: { subFields: [{ slug: 'label', label: 'Amenity', type: 'string' }], maxItems: 60 } }),
      BOOKING, BODY, ORDER],
  },
  {
    slug: 'facilities', label: 'Facilities', labelSingular: 'Facility', icon: 'swimming-pool', wp: ['facility', 'facilities', 'service', 'services', 'restaurant', 'meeting'],
    fields: [TITLE, EXCERPT, IMAGE, GALLERY, f('opening_hours', 'Opening hours', 'string'), BOOKING, BODY, ORDER],
  },
  {
    slug: 'surroundings', label: 'Surroundings', labelSingular: 'Place nearby', icon: 'map-pin', wp: ['hotel_surrounding', 'surrounding', 'attraction', 'destination'],
    fields: [TITLE, EXCERPT, IMAGE, f('distance', 'Distance', 'string', { options: { placeholder: 'e.g. 5 min walk' } }), BODY, ORDER],
  },
  {
    slug: 'pages', label: 'Pages', labelSingular: 'Page', icon: 'file-text', wp: ['page'],
    fields: [TITLE, EXCERPT, IMAGE, BODY],
  },
  {
    slug: 'posts', label: 'Blog', labelSingular: 'Blog post', icon: 'newspaper', wp: ['post'], dateField: 'publishedAt',
    fields: [TITLE, EXCERPT, IMAGE, BODY],
  },
  {
    slug: 'site_text', label: 'Site text', labelSingular: 'Text', icon: 'text-aa', wp: [], routable: false, titleField: 'key',
    description: 'Short texts the page layouts show (headings, buttons, banners), one per key and language.',
    supports: ['revisions', 'search'],
    fields: [
      f('key', 'Key', 'string', { required: true, translatable: false, indexed: true }),
      f('text', 'Text', 'text', { required: true, searchable: true, options: { rows: 3 } }),
    ],
  },
];

const SLUG_RE = /[^a-z0-9_]+/g;

// The collection a WordPress post type goes to: the hotel collection listing it, else a
// collection of its own with the facility shape.
export function collectionForType(type) {
  const known = HOTEL_COLLECTIONS.find((c) => c.wp.includes(type));
  if (known) return known;
  let slug = type.toLowerCase().replace(SLUG_RE, '_').replace(/^[^a-z]+/, '') || 'items';
  if (HOTEL_COLLECTIONS.some((c) => c.slug === slug) || ['content', 'media', 'users', 'revisions', 'taxonomies', 'options', 'audit_logs', 'reorder', 'relations'].includes(slug)) slug = `wp_${slug}`;
  const label = type.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return { slug, label, labelSingular: label, icon: 'folder', wp: [type], fields: [TITLE, EXCERPT, IMAGE, BODY, ORDER] };
}

// The seed definition of a collection (the `wp` list and anything else seed-only removed).
export function seedCollection(c, urlPattern) {
  const out = {
    slug: c.slug, label: c.label, labelSingular: c.labelSingular, icon: c.icon,
    supports: c.supports ?? SUPPORTS,
    routable: c.routable ?? true,
    fields: c.fields,
  };
  if (c.description) out.description = c.description;
  if (c.admin) out.admin = c.admin;
  if (c.titleField) out.titleField = c.titleField;
  if (c.dateField) out.dateField = c.dateField;
  if (urlPattern && out.routable) out.urlPattern = urlPattern;
  return out;
}

const BOOKING_HOST = /mirai|reservation|booking|synxis|cloudbeds|siteminder|bookassist|travelclick|simplotel|ibe\.|hotelrunner|staah|ezee|webhotelier|guestcentric/i;
const CUT_HEADING = /^(other|more|similar|related)\b.*\b(rooms?|suites?|offers?|facilities|places)\b|you may also like/i;
const AMENITY_HEADING = /amenit|in-room|room features|room facilities|what'?s included|features/i;

const blockText = (b) => (b._type === 'block' ? b.children.map((s) => s.text).join('').trim() : '');
const isHeading = (b) => b._type === 'block' && /^h[1-6]$/.test(b.style);

// The first link in the content that goes to a booking engine, or null.
export function bookingUrl(blocks) {
  for (const b of blocks) {
    for (const d of b.markDefs ?? []) {
      if (d._type !== 'link' || !/^https?:\/\//i.test(d.href)) continue;
      const text = b.children.filter((s) => s.marks.includes(d._key)).map((s) => s.text).join(' ');
      if (BOOKING_HOST.test(new URL(d.href).host) || /\bbook\b/i.test(text)) return d.href;
    }
  }
  return null;
}

// Room facts said in the text.
export function roomFacts(text) {
  const facts = {};
  const guests = text.match(/(?:sleeps|accommodates|up to|maximum of|max\.?)\s+(?:up to\s+)?(\d{1,2})\s+(?:guests|adults|persons|people|pax)/i)
    ?? text.match(/\b(\d{1,2})\s+adults?\b/i);
  if (guests) facts.max_guests = Number(guests[1]);
  const size = text.match(/(\d{2,4}(?:[.,]\d+)?)\s*(m²|m2|sq\.?\s*m(?:eters|etres)?|sqm|square\s+met(?:er|re)s|sq\.?\s*ft|square\s+feet)/i);
  if (size) facts.size = `${size[1]} ${/ft|feet/i.test(size[2]) ? 'sq ft' : 'm²'}`;
  const bed = text.match(/\b((?:\d\s+)?(?:super\s+)?(?:king|queen|twin|double|single|sofa)[-\s]+(?:size\s+)?beds?)\b/i);
  if (bed) facts.bed_type = bed[1].replace(/\s+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  return facts;
}

// Fields for one post. kind is the target collection slug; html the WordPress content.
export function extractFields(kind, html, { mediaFor, keyPrefix }) {
  let blocks = htmlToPortableText(html, { mediaFor, keyPrefix });
  const fields = {};

  const cut = blocks.findIndex((b) => isHeading(b) && CUT_HEADING.test(blockText(b)));
  if (cut > 0) {
    // An eyebrow line right above the cut heading ("Rooms & Suites") goes with it.
    const start = cut > 0 && blocks[cut - 1]._type === 'block' && blocks[cut - 1].style === 'normal' && blockText(blocks[cut - 1]).length < 40 ? cut - 1 : cut;
    blocks = blocks.slice(0, start);
  }

  const booking = bookingUrl(blocks);
  if (booking && ['rooms', 'offers', 'facilities'].includes(kind)) {
    fields.booking_url = booking;
    // The button itself ("Book Now"): its link text leaves the text, and a block left empty goes.
    blocks = blocks.map((b) => {
      if (b._type !== 'block') return b;
      const defs = b.markDefs.filter((d) => d.href === booking).map((d) => d._key);
      if (!defs.length) return b;
      const children = b.children.filter((s) => !(s.marks.some((m) => defs.includes(m)) && s.text.trim().length < 30));
      if (children.length) children[children.length - 1] = { ...children[children.length - 1], text: children[children.length - 1].text.replace(/\s+$/, '') };
      return { ...b, children, markDefs: b.markDefs.filter((d) => !defs.includes(d._key) || children.some((s) => s.marks.includes(d._key))) };
    }).filter((b) => b._type !== 'block' || blockText(b));
  }

  if (kind === 'rooms') {
    const amenities = [];
    const keep = [];
    let inAmenities = false;
    for (const [i, b] of blocks.entries()) {
      // The amenities heading is named so in English, or (in any language) a heading followed by a list.
      if (isHeading(b)) inAmenities = AMENITY_HEADING.test(blockText(b)) || Boolean(blocks[i + 1]?.listItem);
      if (inAmenities) {
        if (b.listItem) amenities.push({ label: blockText(b) });
        if (b.listItem || isHeading(b)) continue;
      }
      keep.push(b);
    }
    blocks = keep;
    if (amenities.length) fields.amenities = amenities.filter((a) => a.label);
    Object.assign(fields, roomFacts(portableTextToPlain(blocks) + '\n' + amenities.map((a) => a.label).join('\n')));
  }

  if (kind === 'rooms' || kind === 'facilities') {
    const images = blocks.filter((b) => b._type === 'image');
    if (images.length) fields.gallery = images.map((b) => ({ image: b.asset }));
    blocks = blocks.filter((b) => b._type !== 'image');
  }

  if (kind === 'offers') {
    const text = portableTextToPlain(blocks);
    const code = text.match(/promo(?:tion(?:al)?)?\s*code\s*[:\-]?\s*["“]?([A-Z0-9][A-Z0-9_-]{2,})/i);
    if (code) fields.promo_code = code[1];
    const discount = text.match(/\b(?:up to\s+)?\d{1,2}\s?%\s*(?:off|discount)\b/i);
    if (discount) fields.discount_label = discount[0];
  }

  // Leading and trailing empty-looking lines left by removed widgets.
  while (blocks.length && blocks[blocks.length - 1]._type === 'block' && !blockText(blocks[blocks.length - 1])) blocks.pop();
  fields.body = blocks;
  return fields;
}
