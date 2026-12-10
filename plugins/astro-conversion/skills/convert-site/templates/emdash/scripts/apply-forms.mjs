#!/usr/bin/env node
// Write the WordPress forms (seed/forms.json, from the import) into the site's EmDash database as
// forms of the forms plugin (@emdash-cms/plugin-forms), after the seed. A form whose id or slug
// is already there is left alone, so a form an editor changed is never overwritten.
// Usage: node scripts/apply-forms.mjs [--database data/emdash.db] [--forms seed/forms.json]
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const PLUGIN_ID = 'emdash-forms';

export function applyForms(db, forms) {
  const result = { written: 0, kept: 0 };
  const taken = new Set(
    db.prepare("SELECT id, json_extract(data, '$.slug') AS slug FROM _plugin_storage WHERE plugin_id = ? AND collection = 'forms'")
      .all(PLUGIN_ID).flatMap((r) => [r.id, r.slug]),
  );
  const insert = db.prepare("INSERT INTO _plugin_storage (plugin_id, collection, id, data) VALUES (?, 'forms', ?, ?)");
  for (const { id, data } of forms) {
    if (taken.has(id) || taken.has(data.slug)) {
      result.kept += 1;
      continue;
    }
    insert.run(PLUGIN_ID, id, JSON.stringify(data));
    taken.add(id);
    taken.add(data.slug);
    result.written += 1;
  }
  return result;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { database: { type: 'string' }, forms: { type: 'string' } } });
  const dbPath = values.database ?? `${process.env.DATA_DIR ?? './data'}/emdash.db`;
  const formsPath = values.forms ?? 'seed/forms.json';
  if (!existsSync(formsPath)) {
    console.log(`No ${formsPath}: no forms to import.`);
    process.exit(0);
  }
  if (!existsSync(dbPath)) {
    console.error(`Needs ${dbPath}: apply the seed first.`);
    process.exit(2);
  }
  const db = new DatabaseSync(dbPath);
  const r = applyForms(db, JSON.parse(readFileSync(formsPath, 'utf8')));
  db.close();
  console.log(`Forms: ${r.written} written, ${r.kept} kept (already there).`);
}
