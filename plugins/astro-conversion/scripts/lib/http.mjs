// Polite HTTP for reading a live site: one request at a time, a pause between requests,
// a generic user agent, no cookies, no logins, redirects never followed (one hop is recorded).

const UA = 'Mozilla/5.0 (compatible; site-inventory/1.0)';
let last = 0;

export async function get(url, { delayMs = 500, method = 'GET', body = true } = {}) {
  const wait = last + delayMs - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  for (let attempt = 0; ; attempt++) {
    last = Date.now();
    try {
      const res = await fetch(url, { method, redirect: 'manual', headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }, signal: AbortSignal.timeout(20000) });
      if ((res.status === 429 || res.status === 503) && attempt < 3) {
        await res.body?.cancel();
        const after = Number(res.headers.get('retry-after'));
        await new Promise((r) => setTimeout(r, (Number.isFinite(after) && after > 0 ? Math.min(after, 120) : 10 * (attempt + 1)) * 1000));
        continue;
      }
      const type = res.headers.get('content-type') ?? '';
      const location = res.headers.get('location');
      const text = body && method === 'GET' && res.status === 200 && /html|xml|rss|atom|text/.test(type) ? await res.text() : '';
      if (!text) await res.body?.cancel();
      return {
        url,
        status: res.status,
        type,
        location: location ? new URL(location, url).href : '',
        robotsHeader: res.headers.get('x-robots-tag') ?? '',
        text,
      };
    } catch (e) {
      if (attempt >= 3) return { url, status: 0, type: '', location: '', robotsHeader: '', text: '', error: e.cause?.code ?? e.name };
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

// Follows redirects one hop at a time (up to max) and returns every hop.
export async function chain(url, opts = {}, max = 5) {
  const hops = [];
  let current = url;
  for (let i = 0; i <= max; i++) {
    const res = await get(current, { ...opts, body: false });
    hops.push(res);
    if (!(res.status >= 300 && res.status < 400 && res.location)) break;
    current = res.location;
  }
  return hops;
}
