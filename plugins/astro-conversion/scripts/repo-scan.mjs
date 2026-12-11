#!/usr/bin/env node
// Scans the project repository before review and launch (PRD §11):
//   attribution — no commit carries AI attribution (Co-Authored-By an AI, "Generated with", session links);
//   secrets     — no tracked file holds a key, token, private key or password assignment; no .env tracked;
//   personal    — no tracked file outside migration/raw/ holds an email address or IPv4 address,
//                 except addresses listed in docs/allowed-addresses.txt (the hotel's own public ones).
//   node repo-scan.mjs
// Prints findings as JSON, file and line only (never the matched value). Exit 1 on any finding.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const findings = { attribution: [], secrets: [], personal: [] };

// 1. Commit messages
const ATTRIBUTION = /co-authored-by:.*(claude|anthropic|openai|copilot|gpt)|generated with \[?claude|🤖 generated|claude-session:|noreply@anthropic\.com/i;
for (const entry of git('log', '--all', '--format=%H%x1f%B%x1e').split('\x1e')) {
  const [hash, body] = entry.trim().split('\x1f');
  if (hash && ATTRIBUTION.test(body ?? '')) findings.attribution.push(hash.slice(0, 10));
}

// 2 and 3. Tracked files
const allowed = new Set(fs.existsSync(path.join('docs', 'allowed-addresses.txt')) ? fs.readFileSync(path.join('docs', 'allowed-addresses.txt'), 'utf8').split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean) : []);
const SECRET = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bxkeysib-[0-9a-f]{20,}/i,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bsk_(live|test)_[A-Za-z0-9]{20,}/,
  /\b(password|passwd|secret|api[_-]?key|token|access[_-]?key)\w*\s*[:=]\s*(["'][^"'\s]{8,}["']|[A-Za-z0-9_\-\/+]{16,}(?![\w.(]))/i,
  /postgres(ql)?:\/\/[^:\s]+:[^@\s]+@/i,
];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const IPV4 = /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g;
const SKIP = /^(migration\/raw\/|package-lock\.json$|.*\.(png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm|pdf|zip)$)/i;

for (const file of git('ls-files').split('\n').filter(Boolean)) {
  if (/(^|\/)\.env(\.|$)/.test(file) && !file.endsWith('.env.example')) { findings.secrets.push(`${file}: tracked env file`); continue; }
  if (SKIP.test(file) || !fs.existsSync(file) || fs.statSync(file).size > 5 * 1024 * 1024) continue;
  fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (SECRET.some((re) => re.test(line)) && !/example|placeholder|changeme|<[^>]+>|\$\{/i.test(line)) findings.secrets.push(`${file}:${i + 1}`);
    const emails = (line.match(EMAIL) ?? []).filter((e) => !allowed.has(e.toLowerCase()) && !/@(example\.(com|org)|[\w-]+\.example|2x\.|3x\.)/i.test(e) && !/\.(png|jpe?g|webp|svg)$/i.test(e));
    const ips = (line.match(IPV4) ?? []).filter((ip) => !allowed.has(ip) && !/^(0\.|127\.|10\.|192\.168\.|1\.1\.1\.1$|8\.8\.8\.8$)/.test(ip) && !/version|\d+\.\d+\.\d+\.\d+-/i.test(line));
    if (emails.length || ips.length) findings.personal.push(`${file}:${i + 1}`);
  });
}

const total = Object.values(findings).reduce((n, f) => n + f.length, 0);
process.stdout.write(JSON.stringify({ commitsChecked: git('rev-list', '--all', '--count').trim(), findings: Object.fromEntries(Object.entries(findings).map(([k, v]) => [k, { count: v.length, where: v.slice(0, 30) }])) }, null, 2) + '\n');
process.exit(total ? 1 : 0);
