// Drives the installed Chrome (or Edge) over the DevTools protocol: no npm dependencies.
// Needs Node 22+ (global WebSocket). CHROME_PATH overrides where the browser is found.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

export async function launch() {
  if (typeof WebSocket !== 'function') throw new Error('Node 22 or newer is needed (global WebSocket).');
  const exe = CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('No Chrome or Edge found. Set CHROME_PATH to the browser executable.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-conversion-chrome-'));
  // On Windows the launcher process may exit while the browser keeps running, so wait for the
  // DevToolsActivePort file the browser writes into its profile instead of watching the process.
  spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore', detached: false });
  const portFile = path.join(profile, 'DevToolsActivePort');
  let wsUrl;
  for (let waited = 0; !wsUrl; waited += 200) {
    if (waited > 20000) throw new Error('Browser did not start within 20 s.');
    await new Promise((r) => setTimeout(r, 200));
    const [port, wsPath] = fs.existsSync(portFile) ? fs.readFileSync(portFile, 'utf8').split(/\r?\n/) : [];
    if (port && wsPath) wsUrl = `ws://127.0.0.1:${port}${wsPath}`;
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('Cannot connect to the browser.')); });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else listeners.forEach((l) => l(msg));
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });

  async function newPage() {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const once = (method, timeoutMs = 30000) => new Promise((resolve) => {
      const timer = setTimeout(() => { listeners.delete(l); resolve(null); }, timeoutMs);
      const l = (msg) => { if (msg.sessionId === sessionId && msg.method === method) { clearTimeout(timer); listeners.delete(l); resolve(msg.params); } };
      listeners.add(l);
    });
    await call('Page.enable');
    await call('Runtime.enable');
    return {
      call,
      async viewport(width, height = 900) {
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      },
      async goto(url, settleMs = 1500) {
        const loaded = once('Page.loadEventFired');
        const nav = await call('Page.navigate', { url });
        if (nav.errorText) throw new Error(`${url}: ${nav.errorText}`);
        await loaded;
        await new Promise((r) => setTimeout(r, settleMs));
      },
      async evaluate(expression) {
        const res = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
        return res.result.value;
      },
      async close() { await send('Target.closeTarget', { targetId }); },
    };
  }

  async function close() {
    const closed = new Promise((r) => { ws.onclose = r; });
    try { await send('Browser.close'); } catch {}
    await Promise.race([closed, new Promise((r) => setTimeout(r, 5000))]);
    await new Promise((r) => setTimeout(r, 1000));
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
  }

  return { newPage, close };
}
