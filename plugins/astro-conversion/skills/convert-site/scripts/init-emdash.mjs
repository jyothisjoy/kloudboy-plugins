#!/usr/bin/env node
// Scaffold an EmDash site (the site and its editing admin in one Node server, for Docker hosts
// such as Dokploy) from the kit's templates/emdash, and fill it with the WordPress import that
// emdash-seed.mjs builds from <capture>/wp-mcp/. The content model is the shared hotel model in
// lib/emdash-hotel.mjs, so every site scaffolded this way has the same admin.
// Exit 0 scaffolded, 2 usage error, missing input or a directory that holds other files.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assertNodeVersion } from './lib/node-version.mjs';
import { buildSeed, readDump } from './emdash-seed.mjs';

const HELP = `Usage: node init-emdash.mjs --dir <path> --capture <dir> [options]

Copies the EmDash site template into <path> (new, or holding nothing but .git, .gitignore, a
README, capture/ and .conversion/), then writes the WordPress import into it: seed/seed.json,
seed/seo.json, seed/forms.json, src/emdash-routes.json and emdash-import-report.json. Run npm
install in <path>, then npm run import (or let the container import on its first start) and
npm run dev.

Options:
  --dir <path>          the site folder (required)
  --capture <dir>       the capture folder holding wp-mcp/ from wp-mcp.mjs --content (required)
  --skip-types <a,b>    WordPress post types not imported
  --site-text <file>    JSON { "<key>": { "<locale>": "<text>" } } for the Site text collection
  --help                show this help

Exit codes: 0 scaffolded, 2 usage error, missing input, or a directory holding other files.`;

const ALLOWED_EXISTING = new Set(['.git', '.gitignore', 'README.md', 'README', '.DS_Store', 'capture', '.conversion']);
const APPEND = new Set(['.gitignore']);
const TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'emdash');

export function scaffoldEmdash({ dir, dump, origin, skipTypes = [], siteText = null, template = TEMPLATE }) {
  if (existsSync(dir)) {
    const other = readdirSync(dir).filter((n) => !ALLOWED_EXISTING.has(n));
    if (other.length) throw new Error(`${dir} holds other files (${other.slice(0, 5).join(', ')}); use an empty folder`);
  }
  const host = new URL(origin).host.replace(/^www\./, '');
  const fill = (text) => text.replaceAll('__PACKAGE_NAME__', host.replace(/[^a-z0-9]+/gi, '-').toLowerCase()).replaceAll('__HOST__', host);
  cpSync(template, dir, {
    recursive: true,
    filter: (src) => {
      const name = src.slice(template.length + 1).replace(/\\/g, '/');
      if (!name) return true;
      const target = join(dir, name);
      if (APPEND.has(name) && existsSync(target)) {
        writeFileSync(target, `${readFileSync(target, 'utf8').trimEnd()}\n${readFileSync(src, 'utf8')}`);
        return false;
      }
      return true;
    },
  });
  for (const file of ['package.json', '.env.example', 'README.md']) {
    const p = join(dir, file);
    if (existsSync(p)) writeFileSync(p, fill(readFileSync(p, 'utf8')));
  }
  const { seed, seo, forms, routes, report } = buildSeed({ dump, origin, skipTypes, siteText });
  for (const d of ['seed', 'src']) mkdirSync(join(dir, d), { recursive: true });
  const write = (file, data) => writeFileSync(join(dir, file), `${JSON.stringify(data, null, 2)}\n`);
  write('seed/seed.json', seed);
  write('seed/seo.json', seo);
  write('seed/forms.json', forms);
  write('src/emdash-routes.json', routes);
  write('emdash-import-report.json', report);
  return report;
}

function main() {
  assertNodeVersion();
  let opts;
  try {
    ({ values: opts } = parseArgs({
      args: process.argv.slice(2),
      options: { dir: { type: 'string' }, capture: { type: 'string' }, 'skip-types': { type: 'string' }, 'site-text': { type: 'string' }, help: { type: 'boolean' } },
    }));
  } catch (err) {
    console.error(`${err.message}\n\nRun with --help for usage.`);
    process.exit(2);
  }
  if (opts.help) return console.log(HELP);
  if (!opts.dir || !opts.capture) {
    console.error('--dir and --capture are required.\n\nRun with --help for usage.');
    process.exit(2);
  }
  try {
    const dump = readDump(resolve(opts.capture));
    const origin = dump.summary.origin ?? dump.status?.wordpress?.site_url;
    if (!origin) throw new Error('The dump names no origin (wp-mcp/summary.json): run wp-mcp.mjs again.');
    const siteText = opts['site-text'] ? JSON.parse(readFileSync(resolve(opts['site-text']), 'utf8')) : null;
    const dir = resolve(opts.dir);
    const report = scaffoldEmdash({ dir, dump, origin, skipTypes: (opts['skip-types'] ?? '').split(',').map((s) => s.trim()).filter(Boolean), siteText });
    const counts = Object.entries(report.imported).map(([k, v]) => `${v} ${k}`).join(', ');
    console.log(`EmDash site in ${dir}: ${counts}; ${report.menus} menus, ${report.redirects.imported} redirects, ${report.seo} SEO records, ${report.forms.imported} forms.`);
    console.log(`Next: cd ${dir} && npm install && npm run import && npm run dev (admin at /_emdash/admin).`);
    if (report.redirects.skipped.length || report.review.length || report.forms.notes.length || report.forms.inLayouts.length) console.log('Items to review are listed in emdash-import-report.json.');
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
