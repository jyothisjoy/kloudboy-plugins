#!/usr/bin/env node
// Load the WordPress import into the site's database: the EmDash seed (content model, content in
// every language, menus, redirects; images downloaded from the live WordPress site into the
// uploads folder), then the SEO fields and the forms. Safe to run again: what exists is kept.
// Usage: node scripts/import.mjs [--skip-media] [--on-conflict skip|update]
// DATA_DIR (default ./data) holds emdash.db and uploads/.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Written after a complete import; start.mjs imports again on every start until it exists.
export const MARKER = '.import-done';

export function runImport({ dataDir = process.env.DATA_DIR ?? './data', skipMedia = false, onConflict = 'skip' } = {}) {
  mkdirSync(join(dataDir, 'uploads'), { recursive: true });
  // The emdash CLI, from the package's own bin entry (its exports do not include package.json).
  const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'emdash');
  const { bin } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  const cli = join(pkgDir, typeof bin === 'string' ? bin : bin.emdash);
  const args = [cli, 'seed', 'seed/seed.json', '--database', join(dataDir, 'emdash.db'), '--uploads-dir', join(dataDir, 'uploads'), '--on-conflict', onConflict];
  if (skipMedia) args.push('--skip-media');
  const seed = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (seed.status !== 0) return seed.status ?? 1;
  const seo = spawnSync(process.execPath, ['scripts/apply-seo.mjs', '--database', join(dataDir, 'emdash.db')], { stdio: 'inherit' });
  if (seo.status !== 0) return seo.status ?? 1;
  const forms = spawnSync(process.execPath, ['scripts/apply-forms.mjs', '--database', join(dataDir, 'emdash.db')], { stdio: 'inherit' });
  if (forms.status !== 0) return forms.status ?? 1;
  writeFileSync(join(dataDir, MARKER), `${new Date().toISOString()}\n`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--on-conflict');
  process.exit(runImport({ skipMedia: argv.includes('--skip-media'), onConflict: i >= 0 ? argv[i + 1] : 'skip' }));
}
