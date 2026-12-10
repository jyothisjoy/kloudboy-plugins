#!/usr/bin/env node
// Container start: until a complete import has been recorded in DATA_DIR, load the WordPress
// import (seed, then SEO; a rerun skips what is already there), then run the server.
// IMPORT_ON_FIRST_START=0 starts empty instead; IMPORT_SKIP_MEDIA=1 keeps image URLs pointing at
// the old site instead of downloading them.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MARKER, runImport } from './import.mjs';

const dataDir = process.env.DATA_DIR ?? './data';
if (!existsSync(join(dataDir, MARKER)) && existsSync('seed/seed.json') && process.env.IMPORT_ON_FIRST_START !== '0') {
  console.log(`Importing seed/seed.json into ${dataDir}.`);
  const code = runImport({ dataDir, skipMedia: process.env.IMPORT_SKIP_MEDIA === '1' });
  if (code !== 0) {
    console.error('The import failed, so the server does not start on a half-imported database. Fix the cause and restart: the import resumes.');
    process.exit(code);
  }
}
await import('../dist/server/entry.mjs');
