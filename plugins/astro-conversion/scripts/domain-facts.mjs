#!/usr/bin/env node
// Facts about the live domain that a migration must not break (runbook §3.2): where mail lives,
// the rollback IP, TLS on apex and www, and what the live home page says about itself.
//
//   node domain-facts.mjs hotel.example
//
// Prints JSON. Read-only: DNS lookups (via 1.1.1.1), one TLS handshake per host, one GET of the home page.

import { Resolver } from 'node:dns/promises';
import tls from 'node:tls';

const domain = (process.argv[2] ?? '').replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '').toLowerCase();
if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
  process.stderr.write('Usage: node domain-facts.mjs <domain>   e.g. hotel.example\n');
  process.exit(1);
}

const resolver = new Resolver({ timeout: 5000, tries: 2 });
resolver.setServers(['1.1.1.1', '8.8.8.8']);
const lookup = (fn, name) => fn.call(resolver, name).catch((e) => (e.code === 'ENODATA' || e.code === 'ENOTFOUND' ? [] : { error: e.code }));

function certificate(host) {
  return new Promise((resolve) => {
    const socket = tls.connect({ host, port: 443, servername: host, timeout: 8000 }, () => {
      const cert = socket.getPeerCertificate();
      resolve({
        valid: socket.authorized,
        error: socket.authorized ? undefined : String(socket.authorizationError),
        issuer: cert.issuer?.O ?? cert.issuer?.CN,
        validTo: cert.valid_to ? new Date(cert.valid_to).toISOString().slice(0, 10) : undefined,
        names: cert.subjectaltname?.split(', ').map((n) => n.replace(/^DNS:/, '')),
      });
      socket.end();
    });
    socket.on('timeout', () => { socket.destroy(); resolve({ valid: false, error: 'timeout' }); });
    socket.on('error', (e) => resolve({ valid: false, error: e.code ?? e.message }));
  });
}

async function homePage(origin) {
  try {
    const res = await fetch(`${origin}/`, { redirect: 'manual', headers: { 'user-agent': 'astro-conversion preflight' }, signal: AbortSignal.timeout(15000) });
    const html = res.status === 200 ? await res.text() : '';
    const meta = (name) => html.match(new RegExp(`<meta[^>]+name=["']${name}["'][^>]*content=["']([^"']*)`, 'i'))?.[1];
    return {
      status: res.status,
      location: res.headers.get('location') ?? undefined,
      server: res.headers.get('server') ?? undefined,
      title: html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim(),
      canonical: html.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']*)/i)?.[1],
      robots: meta('robots'),
      generator: [...html.matchAll(/<meta[^>]+name=["']generator["'][^>]*content=["']([^"']*)/gi)].map((m) => m[1]),
      // Whether Search Console is verified by a meta tag (must be carried over) — the value is not recorded.
      hasGoogleVerificationMeta: /name=["']google-site-verification["']/i.test(html),
    };
  } catch (e) {
    return { error: e.cause?.code ?? e.name };
  }
}

const txt = await lookup(resolver.resolveTxt, domain);
const flat = Array.isArray(txt) ? txt.map((parts) => parts.join('')) : txt;
const facts = {
  domain,
  checkedAt: new Date().toISOString(),
  dns: {
    a: await lookup(resolver.resolve4, domain),
    aaaa: await lookup(resolver.resolve6, domain),
    wwwCname: await lookup(resolver.resolveCname, `www.${domain}`),
    wwwA: await lookup(resolver.resolve4, `www.${domain}`),
    ns: await lookup(resolver.resolveNs, domain),
    mx: await lookup(resolver.resolveMx, domain),
    spf: Array.isArray(flat) ? flat.filter((t) => t.startsWith('v=spf1')) : flat,
    googleVerificationTxt: Array.isArray(flat) ? flat.some((t) => t.startsWith('google-site-verification=')) : undefined,
  },
  tls: { apex: await certificate(domain), www: await certificate(`www.${domain}`) },
  home: { apex: await homePage(`https://${domain}`), www: await homePage(`https://www.${domain}`) },
};
process.stdout.write(JSON.stringify(facts, null, 2) + '\n');
