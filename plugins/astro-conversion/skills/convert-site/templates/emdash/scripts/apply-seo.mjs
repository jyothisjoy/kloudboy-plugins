#!/usr/bin/env node
// Write the WordPress SEO fields (seed/seo.json, from the import) into the site's EmDash database,
// after the seed: title, description, canonical, image and noindex per entry, matched by
// collection, slug and language. A seed file cannot carry them. Entries an editor has already
// given SEO fields are left alone unless --force.
// Usage: node scripts/apply-seo.mjs [--database data/emdash.db] [--seo seed/seo.json] [--force]
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const COLLECTION = /^[a-z][a-z0-9_]*$/;

export function applySeo(db, rows, { force = false } = {}) {
  const result = { written: 0, kept: 0, missing: [] };
  const now = new Date().toISOString();
  for (const row of rows) {
    if (!COLLECTION.test(row.collection)) continue;
    const entry = db.prepare(`SELECT id FROM ec_${row.collection} WHERE slug = ? AND locale = ? AND deleted_at IS NULL`).get(row.slug, row.locale);
    if (!entry) {
      result.missing.push(`${row.collection}/${row.locale}/${row.slug}`);
      continue;
    }
    const existing = db.prepare('SELECT seo_title, seo_description FROM _emdash_seo WHERE collection = ? AND content_id = ?').get(row.collection, entry.id);
    if (existing && !force && (existing.seo_title || existing.seo_description)) {
      result.kept += 1;
      continue;
    }
    db.prepare(`INSERT INTO _emdash_seo (collection, content_id, seo_title, seo_description, seo_image, seo_canonical, seo_no_index, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (collection, content_id) DO UPDATE SET seo_title = excluded.seo_title, seo_description = excluded.seo_description,
        seo_image = excluded.seo_image, seo_canonical = excluded.seo_canonical, seo_no_index = excluded.seo_no_index, updated_at = excluded.updated_at`)
      .run(row.collection, entry.id, row.title ?? null, row.description ?? null, row.image ?? null, row.canonical ?? null, row.noIndex ? 1 : 0, now, now);
    result.written += 1;
  }
  return result;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { database: { type: 'string' }, seo: { type: 'string' }, force: { type: 'boolean' } } });
  const dbPath = values.database ?? `${process.env.DATA_DIR ?? './data'}/emdash.db`;
  const seoPath = values.seo ?? 'seed/seo.json';
  if (!existsSync(dbPath) || !existsSync(seoPath)) {
    console.error(`Needs ${dbPath} (apply the seed first) and ${seoPath}.`);
    process.exit(2);
  }
  const db = new DatabaseSync(dbPath);
  const r = applySeo(db, JSON.parse(readFileSync(seoPath, 'utf8')), { force: values.force });
  db.close();
  console.log(`SEO: ${r.written} written, ${r.kept} kept (already edited), ${r.missing.length} not found.`);
  if (r.missing.length) console.log(`Not found: ${r.missing.slice(0, 20).join(', ')}${r.missing.length > 20 ? ' …' : ''}`);
}
