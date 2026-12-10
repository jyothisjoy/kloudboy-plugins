#!/usr/bin/env node
// WordPress MCP source: before the crawl, read what the site's own MCP endpoint knows and a crawl
// from outside cannot see (every published post of every public type, the redirect plugin's
// rules, the SEO plugin's fields, Polylang translation sets, Elementor Custom Code with its
// display conditions, menus, the media library, site settings) into <out>/wp-mcp/, and write
// <out>/wp-mcp/seeds.txt for capture.mjs --seed-file. Read-only: only the tools in
// lib/wp-mcp-client.mjs READ_ONLY_TOOLS are ever called, one at a time, --delay apart.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNodeVersion } from './lib/node-version.mjs';
import { connectWpMcp, McpError } from './lib/wp-mcp-client.mjs';

// Public post types that are builder parts, not pages of the site.
export const DEFAULT_SKIP = ['attachment', 'elementor_library', 'e-floating-buttons', 'pxl-template', 'elementor_snippet'];

const USAGE = `Usage: node wp-mcp.mjs <origin> --out <dir> [options]

Read a WordPress site's MCP endpoint (read-only tools only) into <dir>/wp-mcp/, before the crawl:

  status.json        what the site runs (Elementor, Polylang, Rank Math or Yoast, redirect plugin)
  post-types.json    every post type
  posts.json         { <type>: [published posts] } for every public type not skipped
  seo.json           { <post id>: SEO plugin fields, stored and effective }
  redirects.json     the redirect plugin's rules
  languages.json     Polylang languages (when active)
  custom-code.json   Elementor Custom Code snippets with code and display conditions
  menus.json         navigation menus with their items
  media.json         the media library (images, video, audio, documents)
  site-settings.json front page, permalinks, search-engine visibility, languages
  seeds.txt          every published URL plus every enabled, exact-match redirect source,
                     for: capture.mjs <origin> --out <dir> --seed-file <dir>/wp-mcp/seeds.txt
  summary.json       counts, the tools the site offers, and every call that failed
  content/<type>.json { <post id>: raw post content }, only with --content (for emdash-seed.mjs)
  forms.json         { forms: every Elementor form widget with its settings, unsupported:
                     shortcode forms }, only with --content

Credentials, first match wins (never printed, never written):
  --claude-config <name>  the MCP server <name> from Claude Code's config (~/.claude.json,
                          user or project scope, or ./.mcp.json): its url and headers
  WP_MCP_URL, WP_MCP_AUTHORIZATION
                          the endpoint (default <origin>/wp-json/mcp/wp-content) and the
                          Authorization header value, from the environment

  <origin>              the site, e.g. https://www.example.com
  --out <dir>           the capture folder (wp-mcp/ is written inside it)
  --mcp-url <url>       the endpoint, overriding the config and WP_MCP_URL
  --skip-types <a,b>    post types never seeded (default: ${DEFAULT_SKIP.join(', ')}
                        and every non-public type)
  --content             also keep every post's raw content in content/<type>.json and every
                        Elementor form in forms.json, for an EmDash import (larger answers, so
                        20 posts per call instead of 100, and one call per Elementor page)
  --delay <ms>          time between calls (default 400)
  --help                show this help

Exit codes: 0 done (failed calls are listed in summary.json and printed), 2 usage error or no
credentials, 3 the endpoint cannot be reached or refused the credentials.`;

const MAX_PAGES = 1000;
const MEDIA_KINDS = ['image', 'video', 'audio', 'application'];

class UsageError extends Error {}

const bareHost = (host) => host.toLowerCase().replace(/^www\./, '');

export function parseArgs(argv) {
  const args = { origin: null, out: null, mcpUrl: null, claudeConfig: null, skipTypes: [...DEFAULT_SKIP], delayMs: 400, content: false, help: false };
  const value = (i, flag) => {
    const v = argv[i];
    if (v === undefined || v.startsWith('--')) throw new UsageError(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--content') args.content = true;
    else if (arg === '--out') args.out = value((i += 1), arg);
    else if (arg === '--mcp-url') args.mcpUrl = value((i += 1), arg);
    else if (arg === '--claude-config') args.claudeConfig = value((i += 1), arg);
    else if (arg === '--skip-types') args.skipTypes = value((i += 1), arg).split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--delay') {
      args.delayMs = Number(value((i += 1), arg));
      if (!Number.isInteger(args.delayMs) || args.delayMs < 0) throw new UsageError('--delay must be a whole number of ms');
    } else if (arg.startsWith('--')) throw new UsageError(`unknown option ${arg}`);
    else if (!args.origin) args.origin = arg;
    else throw new UsageError(`unexpected argument ${arg}`);
  }
  if (args.help) return args;
  if (!args.origin) throw new UsageError('<origin> is required');
  if (!args.out) throw new UsageError('--out <dir> is required');
  let url;
  try {
    url = new URL(args.origin);
  } catch {
    throw new UsageError(`<origin> is not a URL: ${args.origin}`);
  }
  if (!/^https?:$/.test(url.protocol)) throw new UsageError('<origin> must be an http or https URL');
  args.origin = url.origin;
  return args;
}

// ${VAR} and ${VAR:-default} in a config value, as Claude Code expands them.
const expand = (s) => String(s).replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_, name, dflt) => process.env[name] ?? dflt ?? '');

// The named MCP server from Claude Code's config files: { url, headers } or null.
export function serverFromClaudeConfig(name, { files = null, cwd = process.cwd() } = {}) {
  const candidates = files ?? [process.env.WP_MCP_CLAUDE_JSON ?? join(homedir(), '.claude.json'), join(cwd, '.mcp.json')];
  for (const file of candidates) {
    if (!file || !existsSync(file)) continue;
    let config;
    try {
      config = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    const scopes = [config.mcpServers, ...Object.values(config.projects ?? {}).map((p) => p?.mcpServers)];
    for (const servers of scopes) {
      const server = servers?.[name];
      if (server?.url) {
        const headers = Object.fromEntries(Object.entries(server.headers ?? {}).map(([k, v]) => [k, expand(v)]));
        return { url: expand(server.url), headers };
      }
    }
  }
  return null;
}

export function resolveEndpoint(args, env = process.env) {
  if (args.claudeConfig) {
    const server = serverFromClaudeConfig(args.claudeConfig);
    if (!server) throw new UsageError(`no MCP server named ${args.claudeConfig} with a url in Claude Code's config`);
    return { url: args.mcpUrl ?? server.url, headers: server.headers };
  }
  const auth = env.WP_MCP_AUTHORIZATION;
  if (!auth) throw new UsageError('no credentials: pass --claude-config <server name>, or set WP_MCP_AUTHORIZATION');
  return { url: args.mcpUrl ?? env.WP_MCP_URL ?? `${args.origin}/wp-json/mcp/wp-content`, headers: { Authorization: auth } };
}

// The list in a tool's answer: payload[key] when it is an array, else its first array value.
export function itemsOf(payload, key) {
  if (Array.isArray(payload?.[key])) return payload[key];
  return Object.values(payload ?? {}).find(Array.isArray) ?? [];
}

// Every page of a paged tool: stops at total_pages, at total, or at a short or empty page.
async function allPages(client, tool, args, key, perPage) {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const payload = await client.call(tool, { ...args, page, per_page: perPage });
    const batch = itemsOf(payload, key);
    items.push(...batch);
    const totalPages = Number(payload?.total_pages);
    const total = Number(payload?.total);
    if (Number.isFinite(totalPages) && totalPages > 0) {
      if (page >= totalPages) break;
    } else if (Number.isFinite(total) && total >= 0) {
      if (items.length >= total) break;
    } else if (batch.length < perPage) break;
    if (batch.length === 0) break;
  }
  return items;
}

// A post's path on this site (www or not), or null for a link elsewhere.
export function sitePath(link, origin) {
  try {
    const url = new URL(link);
    if (bareHost(url.host) !== bareHost(new URL(origin).host)) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

// A redirect rule's single exact source path, or null when it matches more than one URL
// (regex, contains, starts with, ends with) or is switched off.
export function exactSource(rule) {
  if (!rule || rule.enabled === false || rule.regex) return null;
  const sources = Array.isArray(rule.sources) && rule.sources.length ? rule.sources : null;
  if (sources && (sources.length !== 1 || (sources[0].comparison ?? 'exact') !== 'exact')) return null;
  if (!sources && rule.match && rule.match !== 'exact' && rule.match !== 'url') return null;
  const raw = sources ? sources[0].pattern : rule.source;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const s = raw.trim();
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return u.pathname + u.search;
    } catch {
      return null;
    }
  }
  return s.startsWith('/') ? s : `/${s}`;
}

export function seedsFrom({ origin, posts, redirects }) {
  const pages = new Set();
  for (const list of Object.values(posts)) {
    for (const post of list) {
      const path = sitePath(post.link, origin);
      if (path) pages.add(path);
    }
  }
  const sources = new Set(redirects.map(exactSource).filter(Boolean));
  return { pages: [...pages].sort(), redirectSources: [...sources].filter((s) => !pages.has(s)).sort() };
}

export async function dumpWpMcp({ origin, outDir, client, skipTypes = DEFAULT_SKIP, content = false, log = () => {} }) {
  const dir = join(outDir, 'wp-mcp');
  mkdirSync(dir, { recursive: true });
  const write = (file, data) => writeFileSync(join(dir, file), `${JSON.stringify(data, null, 2)}\n`);
  const errors = [];
  const attempt = async (what, fn, fallback) => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof McpError && err.auth) throw err;
      errors.push({ what, error: err.message });
      log(`  ${what}: ${err.message}`);
      return fallback;
    }
  };
  const has = (tool) => client.has(tool);

  const status = has('content-integrations-status') ? await attempt('status', () => client.call('content-integrations-status'), null) : null;
  write('status.json', status);

  const types = has('list-post-types') ? itemsOf(await attempt('post types', () => client.call('list-post-types'), {}), 'post_types') : [];
  write('post-types.json', types);
  const skip = new Set(skipTypes);
  const pageTypes = types.filter((t) => t.public && !skip.has(t.slug) && !t.slug.startsWith('wp_')).map((t) => t.slug);
  if (types.length === 0 && has('list-posts')) pageTypes.push('page', 'post');

  const posts = {};
  if (has('list-posts')) {
    for (const type of pageTypes) {
      const query = { post_type: type, status: 'publish', orderby: 'ID', order: 'ASC', ...(content ? { include_content: true } : {}) };
      const list = await attempt(`posts (${type})`, () => allPages(client, 'list-posts', query, 'posts', content ? 20 : 100), null);
      if (list) posts[type] = list.map(({ content: body, ...rest }) => rest);
      if (list && content) {
        mkdirSync(join(dir, 'content'), { recursive: true });
        write(join('content', `${type}.json`), Object.fromEntries(list.map((p) => [p.id, typeof p.content === 'string' ? p.content : ''])));
      }
      log(`  ${type}: ${list ? list.length : 'failed'}`);
    }
  }
  write('posts.json', posts);

  // With --content, the Elementor forms too (pages and published templates such as footers and
  // popups), for the EmDash import. Shortcode forms (Contact Form 7, WPForms...) are only listed.
  const forms = { forms: [], unsupported: [] };
  if (content && has('elementor-get-structure')) {
    const targets = [];
    for (const [type, list] of Object.entries(posts)) {
      for (const p of list) if (p.elementor?.built_with_elementor) targets.push({ post_id: p.id, post_type: type, language: p.language ?? null, link: p.link ?? null });
    }
    if (has('elementor-list-templates')) {
      const templates = await attempt('elementor templates', () => allPages(client, 'elementor-list-templates', {}, 'templates', 100), []);
      for (const t of templates) {
        if (t.status === 'publish' && !['kit', 'loop-item'].includes(t.template_type)) {
          targets.push({ post_id: t.id, post_type: 'elementor_library', template_type: t.template_type, template_title: t.title, language: null, link: null });
        }
      }
    }
    for (const target of targets) {
      const structure = await attempt(`forms (${target.post_id})`, () => client.call('elementor-get-structure', { post_id: target.post_id, widgets_only: true, search: 'form', include_settings: true }), null);
      for (const el of structure?.elements ?? []) {
        if (el.widget_type === 'form') forms.forms.push({ ...target, element_id: el.id, settings: el.settings ?? {} });
        else if (/\[(contact-form-7|wpforms|gravityform|formidable|ninja_form|fluentform)/i.test(JSON.stringify(el.settings ?? {}))) {
          forms.unsupported.push({ ...target, element_id: el.id, widget_type: el.widget_type, reason: 'a shortcode form plugin, not an Elementor form' });
        }
      }
    }
    log(`  forms: ${forms.forms.length} Elementor forms in ${targets.length} pages and templates`);
  }
  if (content) write('forms.json', forms);

  const seo = {};
  if (has('seo-get-posts')) {
    for (const type of Object.keys(posts)) {
      if (posts[type].length === 0) continue;
      const list = await attempt(`seo (${type})`, () => allPages(client, 'seo-get-posts', { post_type: type }, 'posts', 100), []);
      for (const item of list) if (item?.post_id !== undefined) seo[item.post_id] = item;
    }
  }
  write('seo.json', seo);

  const redirects = has('redirects-list') ? await attempt('redirects', () => allPages(client, 'redirects-list', {}, 'redirects', 200), []) : [];
  write('redirects.json', redirects);

  const polylangActive = status?.polylang?.active !== false;
  const languages = has('polylang-list-languages') && polylangActive ? await attempt('languages', () => client.call('polylang-list-languages'), null) : null;
  write('languages.json', languages);

  const customCode = has('elementor-list-custom-code') ? itemsOf(await attempt('custom code', () => client.call('elementor-list-custom-code', { include_code: true }), {}), 'snippets') : [];
  write('custom-code.json', customCode);

  const menus = has('list-menus') ? itemsOf(await attempt('menus', () => client.call('list-menus', { include_items: true }), {}), 'menus') : [];
  write('menus.json', menus);

  const media = [];
  if (has('list-media')) {
    for (const kind of MEDIA_KINDS) media.push(...(await attempt(`media (${kind})`, () => allPages(client, 'list-media', { mime_type: kind }, 'media', 100), [])));
  }
  write('media.json', media);

  const settings = has('get-site-settings') ? await attempt('site settings', () => client.call('get-site-settings'), null) : null;
  write('site-settings.json', settings);

  const seeds = seedsFrom({ origin, posts, redirects });
  const nonExact = redirects.filter((r) => r.enabled !== false && !exactSource(r));
  writeFileSync(
    join(dir, 'seeds.txt'),
    [
      `# Seeds from the WordPress MCP of ${origin}, for capture.mjs --seed-file.`,
      `# ${seeds.pages.length} published URLs, then ${seeds.redirectSources.length} redirect sources.`,
      ...seeds.pages,
      ...seeds.redirectSources,
      '',
    ].join('\n'),
  );

  const summary = {
    origin,
    fetchedAt: new Date().toISOString(),
    tools: client.tools,
    counts: {
      postTypes: types.length,
      seededTypes: Object.keys(posts),
      posts: Object.fromEntries(Object.entries(posts).map(([t, l]) => [t, l.length])),
      seo: Object.keys(seo).length,
      redirects: redirects.length,
      redirectsNotExact: nonExact.length,
      languages: itemsOf(languages, 'languages').length,
      customCode: customCode.length,
      menus: menus.length,
      media: media.length,
      seedPages: seeds.pages.length,
      seedRedirects: seeds.redirectSources.length,
      forms: forms.forms.length,
    },
    skippedTypes: [...skip],
    content,
    errors,
  };
  write('summary.json', summary);
  return summary;
}

async function main() {
  assertNodeVersion();
  let args;
  let endpoint;
  try {
    args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log(USAGE);
      return;
    }
    endpoint = resolveEndpoint(args);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    console.error(`${err.message}\n\nRun with --help for usage.`);
    process.exit(2);
  }
  const out = resolve(args.out);
  let client;
  try {
    client = await connectWpMcp({ url: endpoint.url, headers: endpoint.headers, delayMs: args.delayMs });
  } catch (err) {
    console.error(`WordPress MCP: ${err.message}`);
    process.exit(3);
  }
  console.log(`WordPress MCP at ${endpoint.url}: ${client.tools.length} tools.`);
  let summary;
  try {
    summary = await dumpWpMcp({ origin: args.origin, outDir: out, client, skipTypes: args.skipTypes, content: args.content, log: (line) => console.log(line) });
  } catch (err) {
    console.error(`WordPress MCP: ${err.message}`);
    process.exit(3);
  } finally {
    await client.close();
  }
  const c = summary.counts;
  const postTotal = Object.values(c.posts).reduce((a, b) => a + b, 0);
  console.log(
    `Wrote ${join(out, 'wp-mcp')}: ${postTotal} published posts in ${c.seededTypes.length} types, ${c.redirects} redirect rules`
      + ` (${c.redirectsNotExact} not exact), ${c.seo} SEO records, ${c.languages} languages, ${c.customCode} custom code snippets,`
      + ` ${c.menus} menus, ${c.media} media items.`,
  );
  console.log(`Seeds: ${c.seedPages} pages and ${c.seedRedirects} redirect sources in ${join(out, 'wp-mcp', 'seeds.txt')}.`);
  if (summary.errors.length) console.log(`${summary.errors.length} call(s) failed; listed in summary.json errors.`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
