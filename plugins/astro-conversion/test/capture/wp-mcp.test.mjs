import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { connectWpMcp, parseRpcBody, resolveToolName } from '../../skills/capture-site/scripts/lib/wp-mcp-client.mjs';
import { exactSource, seedsFrom } from '../../skills/capture-site/scripts/wp-mcp.mjs';
import { checkWpMcp, normText } from '../../skills/capture-site/scripts/wp-mcp-check.mjs';
import { buildReadme } from '../../skills/capture-site/scripts/readme.mjs';

const exec = promisify(execFile);
const WP_MCP = fileURLToPath(new URL('../../skills/capture-site/scripts/wp-mcp.mjs', import.meta.url));
const CHECK = fileURLToPath(new URL('../../skills/capture-site/scripts/wp-mcp-check.mjs', import.meta.url));
const TOKEN = 'Basic dGVzdDp0ZXN0';
const ORIGIN = 'https://www.example.com';

async function run(script, args, env = {}) {
  try {
    const { stdout, stderr } = await exec(process.execPath, [script, ...args], { env: { ...process.env, WP_MCP_AUTHORIZATION: '', WP_MCP_URL: '', ...env } });
    return { code: 0, stdout, stderr };
  } catch (err) {
    if (typeof err.code !== 'number') throw err;
    return { code: err.code, stdout: err.stdout, stderr: err.stderr };
  }
}

const POSTS = {
  page: [
    { id: 1, link: `${ORIGIN}/`, language: 'en', translations: { en: 1, de: 2 } },
    { id: 2, link: `${ORIGIN}/de/`, language: 'de', translations: { en: 1, de: 2 } },
    { id: 3, link: `${ORIGIN}/about-us/`, language: 'en', translations: {}, elementor: { built_with_elementor: true } },
    { id: 4, link: `${ORIGIN}/gone/`, language: 'en', translations: {} },
    { id: 11, link: `${ORIGIN}/checkout/`, language: 'en', translations: {} },
  ],
  hotel_room: [{ id: 10, link: 'https://example.com/room/suite/', language: 'en', translations: {} }],
  elementor_library: [{ id: 99, link: `${ORIGIN}/?elementor_library=header` }],
};

const RULES = [
  { id: 1, source: '/index.html', sources: [{ pattern: 'index.html', comparison: 'exact' }], target: `${ORIGIN}/about-us/`, code: 301, regex: false, enabled: true },
  { id: 2, source: '/old-room/', sources: [{ pattern: 'old-room/', comparison: 'exact' }], target: `${ORIGIN}/room/suite/`, code: 301, regex: false, enabled: true },
  { id: 3, source: '/never/', sources: [{ pattern: 'never/', comparison: 'exact' }], target: `${ORIGIN}/`, code: 301, regex: false, enabled: true },
  { id: 4, source: '^author/.*$', sources: [{ pattern: '^author/.*$', comparison: 'regex' }], target: `${ORIGIN}/blog/`, code: 301, regex: true, enabled: true },
  { id: 5, source: '/off/', sources: [{ pattern: 'off/', comparison: 'exact' }], target: `${ORIGIN}/`, code: 301, regex: false, enabled: false },
  { id: 6, source: '/promo', sources: [{ pattern: 'promo', comparison: 'start' }], target: `${ORIGIN}/`, code: 302, regex: false, enabled: true },
];

const SEO = [
  { post_id: 1, link: `${ORIGIN}/`, seo: { title: 'Home &amp; Stay', description: '' }, effective: { robots: ['index', 'follow'], canonical_url: `${ORIGIN}/`, title_template: 'Home &amp; Stay', description_template: '%excerpt%' } },
  { post_id: 11, link: `${ORIGIN}/checkout/`, seo: {}, effective: { robots: ['noindex', 'follow'], canonical_url: `${ORIGIN}/checkout/`, title_template: 'Checkout' } },
  { post_id: 3, link: `${ORIGIN}/about-us/`, seo: {}, effective: { robots: ['noindex'], canonical_url: `${ORIGIN}/about-us/`, title_template: 'About Us', description_template: 'Who we are' } },
];

// A stub of the WordPress MCP Adapter: JSON-RPC over POST, a session id, paged tools/list,
// list-posts answered as an SSE stream, and 401 without the right Authorization header.
function startMcp({ requests = [] } = {}) {
  const tools = ['content-integrations-status', 'list-post-types', 'list-posts', 'seo-get-posts', 'redirects-list', 'polylang-list-languages', 'elementor-list-custom-code', 'list-menus', 'list-media', 'get-site-settings', 'elementor-list-templates', 'elementor-get-structure', 'update-post'].map((t) => `mcp-adapter-${t}`);
  const answer = (name, args) => {
    const short = name.replace('mcp-adapter-', '');
    if (short === 'content-integrations-status') return { success: true, polylang: { active: true } };
    if (short === 'list-post-types') {
      return {
        success: true,
        post_types: [
          { slug: 'page', public: true },
          { slug: 'hotel_room', public: true },
          { slug: 'elementor_library', public: true },
          { slug: 'attachment', public: true },
          { slug: 'wp_block', public: false },
          { slug: 'rm_content_editor', public: false },
        ],
      };
    }
    if (short === 'list-posts') {
      const all = POSTS[args.post_type] ?? [];
      const per = 2;
      const pages = Math.max(1, Math.ceil(all.length / per));
      const slice = all.slice((args.page - 1) * per, args.page * per).map((p) => (args.include_content ? { ...p, content: `<p>Body of ${p.id}</p>` } : p));
      return { success: true, posts: slice, total: all.length, total_pages: pages, page: args.page };
    }
    if (short === 'seo-get-posts') {
      const list = SEO.filter((s) => (POSTS[args.post_type] ?? []).some((p) => p.id === s.post_id));
      return { success: true, posts: list, total: list.length, total_pages: 1 };
    }
    if (short === 'redirects-list') return { success: true, redirects: RULES, total: RULES.length };
    if (short === 'polylang-list-languages') return { success: true, languages: [{ slug: 'en' }, { slug: 'de' }] };
    if (short === 'elementor-list-custom-code') {
      return { success: true, snippets: [{ id: 7, title: 'GA', status: 'publish', location: 'elementor_head', conditions: ['include/general'] }, { id: 8, title: 'Room schema', status: 'publish', location: 'elementor_head', conditions: ['include/singular/hotel_room/10'] }] };
    }
    if (short === 'list-menus') return { success: true, menus: [{ id: 20, name: 'Main', items: [] }] };
    if (short === 'list-media') {
      const media = args.mime_type === 'image' ? [{ attachment_id: 5, url: `${ORIGIN}/wp-content/uploads/a.jpg` }, { attachment_id: 6, url: `${ORIGIN}/wp-content/uploads/orphan.jpg` }] : [];
      return { success: true, media, total: media.length, total_pages: 1 };
    }
    if (short === 'get-site-settings') return { success: true, settings: { blog_public: 1 } };
    if (short === 'elementor-list-templates') {
      return { success: true, templates: [{ id: 50, title: 'Footer', status: 'publish', template_type: 'footer' }, { id: 51, title: 'Kit', status: 'publish', template_type: 'kit' }], total: 2 };
    }
    if (short === 'elementor-get-structure') {
      const form = { id: `f${args.post_id}`, widget_type: 'form', settings: { form_name: 'Contact', form_fields: [{ custom_id: 'email', field_type: 'email', field_label: 'Email' }] } };
      const shortcode = { id: 's1', widget_type: 'shortcode', settings: { shortcode: '[contact-form-7 id="9"]' } };
      return { success: true, elements: args.post_id === 3 ? [form, shortcode] : args.post_id === 50 ? [form] : [] };
    }
    throw new Error(`unexpected tool ${name}`);
  };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.headers.authorization !== TOKEN) {
        res.writeHead(401).end('{}');
        return;
      }
      if (req.method === 'DELETE') {
        res.writeHead(204).end();
        return;
      }
      const msg = JSON.parse(body);
      requests.push({ method: msg.method, name: msg.params?.name, session: req.headers['mcp-session-id'] ?? null });
      if (!('id' in msg)) {
        res.writeHead(202).end();
        return;
      }
      let result;
      if (msg.method === 'initialize') result = { protocolVersion: '2025-06-18', serverInfo: { name: 'stub' }, capabilities: { tools: {} } };
      else if (msg.method === 'tools/list') {
        const half = Math.ceil(tools.length / 2);
        result = msg.params?.cursor ? { tools: tools.slice(half).map((name) => ({ name })) } : { tools: tools.slice(0, half).map((name) => ({ name })), nextCursor: 'p2' };
      } else if (msg.method === 'tools/call') result = { content: [{ type: 'text', text: JSON.stringify(answer(msg.params.name, msg.params.arguments)) }] };
      const reply = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
      if (msg.params?.name === 'mcp-adapter-list-posts') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Mcp-Session-Id': 'sess-1' });
        res.end(`: keep-alive\n\nevent: message\ndata: ${reply}\n\n`);
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sess-1' });
        res.end(reply);
      }
    });
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => {
      done({
        url: `http://127.0.0.1:${server.address().port}/wp-json/mcp/wp-content`,
        requests,
        close: () => new Promise((closed) => {
          server.closeAllConnections();
          server.close(() => closed());
        }),
      });
    });
  });
}

test('parseRpcBody reads plain JSON and SSE streams, and resolveToolName matches only the exact or adapter-prefixed name', () => {
  assert.deepEqual(parseRpcBody('{"jsonrpc":"2.0","id":3,"result":{"a":1}}', 'application/json', 3).result, { a: 1 });
  const sse = ': ping\n\nevent: message\ndata: {"jsonrpc":"2.0","id":1,"result":{}}\n\nevent: message\ndata: {"jsonrpc":"2.0",\ndata: "id":2,"result":{"b":2}}\n\n';
  assert.deepEqual(parseRpcBody(sse, 'text/event-stream', 2).result, { b: 2 });
  assert.equal(parseRpcBody(sse, 'text/event-stream', 9), null);
  assert.equal(resolveToolName(['mcp-adapter-list-posts', 'mcp-adapter-get-post'], 'list-posts'), 'mcp-adapter-list-posts');
  assert.equal(resolveToolName(['mcp-adapter-get-post'], 'post'), null);
  assert.equal(resolveToolName(['mcp-adapter-delete-list-posts'], 'list-posts'), null, 'never a looser suffix');
});

test('exactSource takes only enabled, single, exact-match rules', () => {
  assert.equal(exactSource(RULES[0]), '/index.html');
  assert.equal(exactSource(RULES[3]), null, 'regex');
  assert.equal(exactSource(RULES[4]), null, 'disabled');
  assert.equal(exactSource(RULES[5]), null, 'starts with');
  assert.equal(exactSource({ source: `${ORIGIN}/x/?a=1`, enabled: true }), '/x/?a=1');
  const seeds = seedsFrom({ origin: ORIGIN, posts: { page: POSTS.page }, redirects: RULES });
  assert.deepEqual(seeds.pages, ['/', '/about-us/', '/checkout/', '/de/', '/gone/']);
  assert.deepEqual(seeds.redirectSources, ['/index.html', '/never/', '/old-room/']);
});

test('the client refuses every tool that is not read-only, and sends the session id', async () => {
  const mcp = await startMcp();
  try {
    const client = await connectWpMcp({ url: mcp.url, headers: { Authorization: TOKEN }, delayMs: 0 });
    assert.equal(client.tools.length, 13, 'both tools/list pages');
    assert.equal(client.has('update-post'), false);
    await assert.rejects(client.call('update-post', { id: 1 }), /not a read-only tool/);
    assert.equal(mcp.requests.filter((r) => r.name === 'mcp-adapter-update-post').length, 0, 'never sent');
    const posts = await client.call('list-posts', { post_type: 'page', page: 1, per_page: 2 });
    assert.equal(posts.posts.length, 2);
    assert.equal(mcp.requests.at(-1).session, 'sess-1');
    await client.close();
  } finally {
    await mcp.close();
  }
});

test('wp-mcp.mjs writes wp-mcp/ and seeds.txt, skipping builder and private types', async () => {
  const mcp = await startMcp();
  const dir = mkdtempSync(join(tmpdir(), 'wp-mcp-test-'));
  try {
    const result = await run(WP_MCP, [ORIGIN, '--out', dir, '--mcp-url', mcp.url, '--delay', '0'], { WP_MCP_AUTHORIZATION: TOKEN });
    assert.equal(result.code, 0, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /dGVzdDp0ZXN0/, 'the credential is never printed');
    const read = (f) => JSON.parse(readFileSync(join(dir, 'wp-mcp', f), 'utf8'));
    assert.deepEqual(Object.keys(read('posts.json')), ['page', 'hotel_room']);
    assert.equal(read('posts.json').page.length, 5, 'three pages of list-posts, as SSE');
    assert.deepEqual(Object.keys(read('seo.json')).sort(), ['1', '11', '3']);
    assert.equal(read('redirects.json').length, 6);
    assert.equal(read('media.json').length, 2);
    const summary = read('summary.json');
    assert.deepEqual(summary.errors, []);
    assert.equal(summary.counts.redirectsNotExact, 2);
    const seeds = readFileSync(join(dir, 'wp-mcp/seeds.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
    assert.deepEqual(seeds, ['/', '/about-us/', '/checkout/', '/de/', '/gone/', '/room/suite/', '/index.html', '/never/', '/old-room/']);
    assert.doesNotMatch(readFileSync(join(dir, 'wp-mcp/summary.json'), 'utf8'), /dGVzdDp0ZXN0/, 'the credential is never written');
  } finally {
    await mcp.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('wp-mcp.mjs --content writes each type\'s post content apart and keeps posts.json lean', async () => {
  const mcp = await startMcp();
  const dir = mkdtempSync(join(tmpdir(), 'wp-mcp-test-'));
  try {
    const result = await run(WP_MCP, [ORIGIN, '--out', dir, '--mcp-url', mcp.url, '--delay', '0', '--content'], { WP_MCP_AUTHORIZATION: TOKEN });
    assert.equal(result.code, 0, result.stderr);
    const read = (f) => JSON.parse(readFileSync(join(dir, 'wp-mcp', f), 'utf8'));
    assert.ok(read('posts.json').page.every((p) => !('content' in p)));
    const pages = read('content/page.json');
    assert.equal(Object.keys(pages).length, 5);
    const first = read('posts.json').page[0];
    assert.equal(pages[first.id], `<p>Body of ${first.id}</p>`);
    const forms = read('forms.json');
    assert.deepEqual(forms.forms.map((f) => [f.post_id, f.element_id, f.settings.form_name]), [[3, 'f3', 'Contact'], [50, 'f50', 'Contact']], 'page and footer forms, not the kit');
    assert.equal(forms.forms[1].template_type, 'footer');
    assert.deepEqual(forms.unsupported.map((u) => [u.post_id, u.widget_type]), [[3, 'shortcode']]);
  } finally {
    await mcp.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('wp-mcp.mjs reads the endpoint from Claude Code config, and exits 2 or 3 on credential problems', async () => {
  const mcp = await startMcp();
  const dir = mkdtempSync(join(tmpdir(), 'wp-mcp-test-'));
  try {
    const config = join(dir, 'claude.json');
    writeFileSync(config, JSON.stringify({ projects: { '/x': { mcpServers: { 'site-content': { type: 'http', url: mcp.url, headers: { Authorization: '${SITE_TOKEN}' } } } } } }));
    const ok = await run(WP_MCP, [ORIGIN, '--out', join(dir, 'c'), '--claude-config', 'site-content', '--delay', '0'], { WP_MCP_CLAUDE_JSON: config, SITE_TOKEN: TOKEN });
    assert.equal(ok.code, 0, ok.stderr);
    const missing = await run(WP_MCP, [ORIGIN, '--out', join(dir, 'c'), '--claude-config', 'nope'], { WP_MCP_CLAUDE_JSON: config });
    assert.equal(missing.code, 2);
    assert.equal((await run(WP_MCP, [ORIGIN, '--out', join(dir, 'c')])).code, 2, 'no credentials');
    const refused = await run(WP_MCP, [ORIGIN, '--out', join(dir, 'c'), '--mcp-url', mcp.url, '--delay', '0'], { WP_MCP_AUTHORIZATION: 'Basic wrong' });
    assert.equal(refused.code, 3);
    assert.match(refused.stderr, /refused/);
  } finally {
    await mcp.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeCapture(dir) {
  const json = (f, d) => {
    mkdirSync(join(dir, f, '..'), { recursive: true });
    writeFileSync(join(dir, f), JSON.stringify(d));
  };
  json('meta.json', { origin: ORIGIN, canonicalOrigin: ORIGIN });
  json('inventory.json', [
    { path: '/', status: 200, title: 'Home & Stay', description: 'x', canonical: `${ORIGIN}/`, robots: null, alternates: [{ href: `${ORIGIN}/`, hreflang: 'en' }] },
    { path: '/de/', status: 200, title: 'Startseite', canonical: `${ORIGIN}/de/`, robots: null, alternates: [{ href: `${ORIGIN}/`, hreflang: 'en' }] },
    { path: '/about-us/', status: 200, title: 'About', description: 'Who we are', canonical: `${ORIGIN}/about-us/`, robots: 'index, follow', alternates: [] },
    { path: '/gone/', status: 404 },
    { path: '/room/suite/', status: 200, title: 'Suite', alternates: [] },
    { path: '/never/', status: 404 },
    { path: '/checkout/', status: 200, title: 'Checkout', canonical: null, robots: 'noindex, follow', alternates: [] },
  ]);
  json('redirects.json', [
    { from: '/index.html', to: '/about-us/', status: 301, source: 'seed' },
    { from: '/old-room/', to: '/', status: 302, source: 'seed' },
  ]);
  json('media.json', [{ url: `${ORIGIN}/wp-content/uploads/a.jpg`, path: '/wp-content/uploads/a.jpg' }]);
  json('wp-mcp/summary.json', { fetchedAt: '2026-12-10T00:00:00Z', counts: { posts: { page: 4, hotel_room: 1 }, redirects: 6, redirectsNotExact: 2 }, errors: [] });
  json('wp-mcp/posts.json', { page: POSTS.page, hotel_room: POSTS.hotel_room });
  json('wp-mcp/seo.json', Object.fromEntries(SEO.map((s) => [s.post_id, s])));
  json('wp-mcp/redirects.json', RULES);
  json('wp-mcp/custom-code.json', [
    { id: 7, title: 'GA', status: 'publish', location: 'elementor_head', conditions: ['include/general'] },
    { id: 8, title: 'Room schema', status: 'publish', location: 'elementor_head', conditions: ['include/singular/hotel_room/10'] },
  ]);
  json('wp-mcp/media.json', [{ url: `${ORIGIN}/wp-content/uploads/a.jpg` }, { url: `${ORIGIN}/wp-content/uploads/orphan.jpg` }]);
}

test('wp-mcp-check compares the MCP with the capture and the README reports it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wp-mcp-check-'));
  try {
    writeCapture(dir);
    const check = checkWpMcp(dir);
    assert.equal(check.posts.published, 6);
    assert.deepEqual(check.posts.missing.map((p) => [p.path, p.state, p.status]), [['/gone/', 'status', 404]]);
    assert.equal(check.redirects.matched, 1);
    assert.deepEqual(check.redirects.differs.map((d) => [d.source, d.capturedTo, d.capturedStatus]), [['/old-room/', '/', 302]]);
    assert.deepEqual(check.redirects.notSeen.map((d) => [d.source, d.captured]), [['/never/', 404]]);
    assert.deepEqual(check.redirects.needsDecision.map((d) => [d.id, d.match]), [[4, 'regex'], [6, 'start']]);
    assert.equal(check.redirects.disabled, 1);
    assert.deepEqual(check.seo.mismatches.map((m) => [m.path, m.field]), [['/about-us/', 'title'], ['/about-us/', 'noindex']], '&amp; decodes; %templates are skipped; no canonical on a noindex page');
    assert.deepEqual(check.translations.missing, [{ path: '/', lang: 'de', expected: '/de/' }]);
    assert.deepEqual(check.customCode.conditional.map((s) => s.id), [8]);
    assert.deepEqual(check.media.files, ['/wp-content/uploads/orphan.jpg']);

    const result = await run(CHECK, ['--capture', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Redirect rules: 1 matched, 1 different, 1 not seen, 2 need a decision/);
    const readme = buildReadme(dir);
    assert.match(readme, /^## WordPress \(MCP\)$/m);
    assert.match(readme, /- Published posts: page 4, hotel_room 1/, 'from summary.json counts');
    assert.match(readme, /WordPress lists page 4 as published but \/gone\/ answered 404/);
    assert.match(readme, /Redirect rule 4 matches more than one URL \(regex/);
    assert.equal((await run(CHECK, ['--capture', join(dir, 'nope')])).code, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('normText decodes entities and collapses whitespace', () => {
  assert.equal(normText(' A &amp; B&#039;s\n  &#8211; C '), "A & B's – C");
  assert.equal(normText(null), '');
});
