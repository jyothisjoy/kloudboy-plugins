// A minimal, read-only MCP client for a WordPress site's MCP endpoint (the WordPress MCP Adapter,
// Streamable HTTP transport: JSON-RPC over POST, answered as JSON or as an SSE stream).
// connectWpMcp({ url, headers, delayMs, timeoutMs, fetchImpl }) -> { tools, has(name), call(name, args), close() }.
// Tool names are given without the adapter prefix ("list-posts"); the server's name is resolved
// from tools/list ("mcp-adapter-list-posts"). Only READ_ONLY_TOOLS can ever be called:
// the capture never writes to the site. Calls run one at a time, delayMs apart.

export const READ_ONLY_TOOLS = new Set([
  'content-integrations-status',
  'list-post-types',
  'list-posts',
  'seo-get-posts',
  'redirects-list',
  'polylang-list-languages',
  'elementor-list-custom-code',
  'list-menus',
  'list-media',
  'get-site-settings',
  'elementor-list-templates',
  'elementor-get-structure',
]);

export const PROTOCOL_VERSION = '2025-06-18';
const CLIENT_INFO = { name: 'astro-conversion-kit', version: '0.1.0' };

export class McpError extends Error {
  constructor(message, { status = null, auth = false } = {}) {
    super(message);
    this.status = status;
    this.auth = auth;
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// The JSON-RPC message answering `id` in a response body: plain JSON, or the `data:` lines of an
// SSE stream (one event per blank-line-separated block; multi-line data joined with \n).
export function parseRpcBody(text, contentType, id) {
  const messages = [];
  if (/text\/event-stream/i.test(contentType ?? '')) {
    for (const block of String(text).split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue;
      try {
        messages.push(JSON.parse(data));
      } catch {
        // not JSON: a keep-alive or comment
      }
    }
  } else if (String(text).trim()) {
    const parsed = JSON.parse(text);
    messages.push(...(Array.isArray(parsed) ? parsed : [parsed]));
  }
  return messages.find((m) => m && m.id === id) ?? null;
}

// A tool result's payload: structuredContent when present, else the first text content parsed
// as JSON (the WordPress adapter returns JSON text), else the text itself.
export function toolPayload(result) {
  if (result?.structuredContent && typeof result.structuredContent === 'object') return result.structuredContent;
  const text = (result?.content ?? []).find((c) => c?.type === 'text')?.text;
  if (text === undefined) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// The server's name for a tool: the short name itself, or the WordPress MCP Adapter's prefixed
// form. Never a looser suffix match, so "list-posts" can never resolve to "delete-list-posts".
export const TOOL_PREFIXES = ['mcp-adapter-', 'mcp_adapter_'];
export function resolveToolName(names, short) {
  return [short, ...TOOL_PREFIXES.map((p) => `${p}${short}`)].find((n) => names.includes(n)) ?? null;
}

export async function connectWpMcp({ url, headers = {}, delayMs = 400, timeoutMs = 120_000, fetchImpl = globalThis.fetch }) {
  let nextId = 1;
  let sessionId = null;
  let last = 0;

  async function post(message, { expectReply = true } = {}) {
    const wait = last + delayMs - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': PROTOCOL_VERSION,
          ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
        },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new McpError(`cannot reach ${url}: ${err.cause?.code ?? err.message}`);
    }
    const sid = res.headers.get('mcp-session-id');
    if (sid) sessionId = sid;
    const text = await res.text();
    if (res.status === 401 || res.status === 403) {
      throw new McpError(`${url} answered ${res.status}: the credentials were refused`, { status: res.status, auth: true });
    }
    if (!expectReply) return null;
    if (res.status !== 200) throw new McpError(`${url} answered ${res.status} to ${message.method}`, { status: res.status });
    let reply;
    try {
      reply = parseRpcBody(text, res.headers.get('content-type'), message.id);
    } catch {
      throw new McpError(`${url} answered ${message.method} with something that is not JSON-RPC`);
    }
    if (!reply) throw new McpError(`${url} sent no answer to ${message.method}`);
    if (reply.error) throw new McpError(`${message.method}: ${reply.error.message ?? JSON.stringify(reply.error)}`);
    return reply.result;
  }

  const request = (method, params) => post({ jsonrpc: '2.0', id: nextId++, method, params });

  const init = await request('initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO });
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { expectReply: false });

  const tools = [];
  let cursor;
  do {
    const page = await request('tools/list', cursor ? { cursor } : {});
    tools.push(...(page?.tools ?? []).map((t) => t.name));
    cursor = page?.nextCursor;
  } while (cursor);

  return {
    server: init?.serverInfo ?? null,
    tools,
    has: (short) => READ_ONLY_TOOLS.has(short) && resolveToolName(tools, short) !== null,
    async call(short, args = {}) {
      if (!READ_ONLY_TOOLS.has(short)) throw new McpError(`refused: ${short} is not a read-only tool`);
      const name = resolveToolName(tools, short);
      if (!name) throw new McpError(`the site's MCP has no ${short} tool`);
      const result = await request('tools/call', { name, arguments: args });
      const payload = toolPayload(result);
      if (result?.isError || payload?.success === false) {
        const why = typeof payload === 'string' ? payload : payload?.message ?? payload?.error ?? JSON.stringify(payload);
        throw new McpError(`${short}: ${why}`);
      }
      return payload;
    },
    async close() {
      if (!sessionId) return;
      try {
        await fetchImpl(url, { method: 'DELETE', headers: { ...headers, 'Mcp-Session-Id': sessionId }, signal: AbortSignal.timeout(10_000) });
      } catch {
        // the session expires on its own
      }
    },
  };
}
