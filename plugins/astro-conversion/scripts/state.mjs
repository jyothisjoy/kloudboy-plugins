#!/usr/bin/env node
// The project's progress file, .astro-conversion/state.json (PRD §7). The only writer of it.
//
//   node state.mjs init --origin https://hotel.example [--repo owner/repo]
//   node state.mjs validate [file]
//   node state.mjs require <step>              exit 2 with the command to run instead when out of order
//   node state.mjs start <step>
//   node state.mjs finish <step> --summary "..." [--evidence path]
//   node state.mjs gate <step> --ask "..." [--evidence path] [--summary "..."]
//   node state.mjs approve <gate|step> [--note "..."]
//   node state.mjs fail <step> --reason "..."
//   node state.mjs skip <step> --reason "..."
//   node state.mjs distro <version>             records the pinned distro tag (setup)
//   node state.mjs scope <key>=yes|no ...      features: forms, popups, ...; content types: type:<name>=yes|no;
//                                              languages: lang:<code>=yes|no|default (one default, always kept)
//   node state.mjs status
//
// Exit codes: 0 ok, 1 usage or invalid state, 2 refused (out of order or wrong status).
// Works on the current directory; --dir <path> to point elsewhere.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPS, STATUSES, FEATURES, stepById, stepByGate, commandFor, missingFor, describe } from './lib/steps.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginVersion = JSON.parse(fs.readFileSync(path.join(here, '..', '.claude-plugin', 'plugin.json'), 'utf8')).version;

const [, , verb, ...rest] = process.argv;
const flags = {};
const args = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[++i] ?? '';
  else args.push(rest[i]);
}
const dir = path.resolve(flags.dir ?? '.');
const file = path.join(dir, '.astro-conversion', 'state.json');

function exit(code, line) {
  (code === 0 ? process.stdout : process.stderr).write(line + '\n');
  process.exit(code);
}

function now() {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const local = new Date(d.getTime() + off * 60000).toISOString().slice(0, 19);
  return `${local}${off >= 0 ? '+' : '-'}${pad(off / 60)}:${pad(off % 60)}`;
}

// Secrets, tokens and personal data never go in the state file.
const FORBIDDEN = /(password|passwd|secret|token|api[_-]?key|bearer|authorization)\s*[:=]|[?&](token|key|sig|signature|auth)=|-----BEGIN|[\w.+-]+@[\w-]+\.[\w.-]+/i;

function validate(state) {
  const errors = [];
  const isStr = (v) => typeof v === 'string';
  if (state?.schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (state?.plugin !== 'astro-conversion') errors.push('plugin must be "astro-conversion"');
  if (!isStr(state?.pluginVersion)) errors.push('pluginVersion must be a string');
  if (!state?.site || !isStr(state.site.origin) || !/^https?:\/\/[^/?#]+$/.test(state.site.origin)) errors.push('site.origin must be an origin like https://hotel.example');
  if (state?.scope == null || typeof state.scope !== 'object') errors.push('scope must be an object');
  else if (state.scope.languages != null) {
    if (Object.values(state.scope.languages).some((v) => typeof v !== 'boolean')) errors.push('scope.languages values must be true or false');
    if (state.scope.languages[state.scope.defaultLanguage] !== true) errors.push('scope.defaultLanguage must be one of the kept scope.languages');
  }
  if (!Array.isArray(state?.steps)) errors.push('steps must be an array');
  else {
    const seen = new Set();
    for (const s of state.steps) {
      const def = stepById(s?.id);
      if (!def) { errors.push(`unknown step "${s?.id}"`); continue; }
      if (seen.has(s.id)) errors.push(`step "${s.id}" appears twice`);
      seen.add(s.id);
      if (!STATUSES.includes(s.status)) errors.push(`step "${s.id}": status "${s.status}" is not one of ${STATUSES.join(', ')}`);
      if (s.status === 'awaiting-approval' && !(s.gate && s.gate.id === def.gate && isStr(s.gate.ask))) errors.push(`step "${s.id}": awaiting approval needs gate { id: "${def.gate}", ask }`);
      if (s.gate != null && (typeof s.gate !== 'object' || s.gate.id !== def.gate)) errors.push(`step "${s.id}": gate id must be "${def.gate}"`);
      for (const k of ['startedAt', 'finishedAt']) if (s[k] != null && Number.isNaN(Date.parse(s[k]))) errors.push(`step "${s.id}": ${k} is not a date`);
      for (const k of ['summary', 'evidence']) if (s[k] != null && !isStr(s[k])) errors.push(`step "${s.id}": ${k} must be a string`);
      if (s.evidence != null && (path.isAbsolute(s.evidence) || s.evidence.includes('..'))) errors.push(`step "${s.id}": evidence must be a path inside the project`);
    }
  }
  if (FORBIDDEN.test(JSON.stringify(state ?? {}))) errors.push('looks like it holds a secret, token or email address; remove it');
  return errors;
}

function load() {
  if (!fs.existsSync(file)) exit(2, 'No .astro-conversion/state.json here. Run /astro-conversion:preflight first.');
  let state;
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { exit(1, `state.json does not parse: ${e.message}`); }
  const errors = validate(state);
  if (errors.length) exit(1, `state.json is invalid: ${errors.join('; ')}`);
  return state;
}

function save(state) {
  const errors = validate(state);
  if (errors.length) exit(1, `Not saved, the result would be invalid: ${errors.join('; ')}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

const entryOf = (state, id) => {
  if (!stepById(id)) exit(1, `Unknown step "${id}". Steps: ${STEPS.map((s) => s.id).join(', ')}`);
  return state.steps.find((s) => s.id === id);
};

function refuseIfOutOfOrder(state, id) {
  const missing = missingFor(state, id);
  if (missing.length) exit(2, `${commandFor(id)} cannot run yet: ${missing.map(commandFor).join(', ')} must be done first. Run ${commandFor(missing[0])} first.`);
}

function need(value, name) {
  if (!value) exit(1, `--${name} is required`);
  return value;
}

switch (verb) {
  case 'init': {
    if (fs.existsSync(file)) exit(2, '.astro-conversion/state.json already exists; not overwritten.');
    const origin = need(flags.origin, 'origin').replace(/\/+$/, '');
    const site = { origin };
    if (flags.repo) site.repo = flags.repo;
    save({
      schemaVersion: 1,
      plugin: 'astro-conversion',
      pluginVersion,
      site,
      distroVersion: null,
      scope: {},
      steps: STEPS.map((s) => ({ id: s.id, status: 'not-started' })),
    });
    exit(0, `Created .astro-conversion/state.json for ${origin}`);
  }
  case 'validate': {
    const target = args[0] ? path.resolve(args[0]) : file;
    let state;
    try { state = JSON.parse(fs.readFileSync(target, 'utf8')); } catch (e) { exit(1, `${target}: ${e.message}`); }
    const errors = validate(state);
    exit(errors.length ? 1 : 0, errors.length ? `invalid: ${errors.join('; ')}` : 'valid');
  }
  case 'require': {
    const id = need(args[0], 'step');
    if (!fs.existsSync(file) && id !== 'preflight') exit(2, `No .astro-conversion/state.json here. Run /astro-conversion:preflight first.`);
    if (!fs.existsSync(file)) exit(0, 'ok');
    const state = load();
    entryOf(state, id);
    refuseIfOutOfOrder(state, id);
    exit(0, 'ok');
  }
  case 'start': {
    const state = load();
    const s = entryOf(state, need(args[0], 'step'));
    refuseIfOutOfOrder(state, s.id);
    // Re-running a step (e.g. after the owner asked for changes at its gate) reopens it.
    Object.assign(s, { status: 'running', startedAt: now() });
    delete s.finishedAt; delete s.gate;
    save(state);
    exit(0, `${s.id}: running`);
  }
  case 'finish': {
    const state = load();
    const s = entryOf(state, need(args[0], 'step'));
    if (s.status !== 'running') exit(2, `${s.id} is ${s.status}, not running; run start first.`);
    if (stepById(s.id).gate) exit(2, `${s.id} ends at gate ${stepById(s.id).gate}; use "gate", not "finish".`);
    Object.assign(s, { status: 'done', finishedAt: now(), summary: need(flags.summary, 'summary') });
    if (flags.evidence) s.evidence = flags.evidence;
    save(state);
    exit(0, `${s.id}: done`);
  }
  case 'gate': {
    const state = load();
    const s = entryOf(state, need(args[0], 'step'));
    if (s.status !== 'running') exit(2, `${s.id} is ${s.status}, not running; run start first.`);
    const gate = stepById(s.id).gate;
    if (!gate) exit(2, `${s.id} has no gate; use "finish".`);
    s.status = 'awaiting-approval';
    s.gate = { id: gate, ask: need(flags.ask, 'ask') };
    if (flags.evidence) s.evidence = flags.evidence;
    if (flags.summary) s.summary = flags.summary;
    save(state);
    exit(0, `${s.id}: waiting for approval of ${gate}`);
  }
  case 'approve': {
    const state = load();
    const key = need(args[0], 'gate');
    const def = stepByGate(key) ?? stepById(key);
    if (!def) exit(1, `No gate or step called "${key}".`);
    const s = entryOf(state, def.id);
    if (s.status !== 'awaiting-approval') exit(2, `${def.id} is ${s.status}; there is no open gate to approve.`);
    s.status = 'done';
    s.finishedAt = now();
    s.gate.approvedAt = s.finishedAt;
    if (flags.note) s.gate.note = flags.note;
    save(state);
    exit(0, `${def.gate} approved; ${def.id}: done`);
  }
  case 'fail':
  case 'skip': {
    const state = load();
    const s = entryOf(state, need(args[0], 'step'));
    Object.assign(s, { status: verb === 'fail' ? 'failed' : 'skipped', finishedAt: now(), summary: need(flags.reason, 'reason') });
    save(state);
    exit(0, `${s.id}: ${s.status}`);
  }
  case 'scope': {
    const state = load();
    if (!args.length) exit(1, 'Give at least one key=yes|no.');
    for (const pair of args) {
      const m = /^(type:|lang:)?([\w-]+)=(yes|no|default)$/.exec(pair);
      if (!m || (m[3] === 'default' && m[1] !== 'lang:')) exit(1, `"${pair}" is not key=yes|no (or lang:<code>=default)`);
      const yes = m[3] !== 'no';
      if (m[1] === 'lang:') {
        if (!/^[a-z]{2,3}$/.test(m[2])) exit(1, `"${m[2]}" is not a language code like en or ar`);
        if (!yes && state.scope.defaultLanguage === m[2]) exit(1, `${m[2]} is the default language and is always kept`);
        state.scope.languages = { ...state.scope.languages, [m[2]]: yes };
        if (m[3] === 'default') state.scope.defaultLanguage = m[2];
        continue;
      }
      if (m[1]) {
        state.scope.contentTypes = { ...state.scope.contentTypes, [m[2]]: yes };
        continue;
      }
      if (!FEATURES.includes(m[2])) exit(1, `Unknown feature "${m[2]}". Features: ${FEATURES.join(', ')}`);
      state.scope[m[2]] = yes;
      const s = entryOf(state, `integrate:${m[2]}`);
      if (!yes) Object.assign(s, { status: 'skipped', summary: 'scope: not needed', finishedAt: now() });
      else if (s.status === 'skipped') { s.status = 'not-started'; delete s.summary; delete s.finishedAt; }
    }
    save(state);
    exit(0, 'scope saved');
  }
  case 'distro': {
    const state = load();
    if (!/^v\d+\.\d+\.\d+$/.test(args[0] ?? '')) exit(1, 'Give the distro tag, e.g. v1.2.0');
    state.distroVersion = args[0];
    save(state);
    exit(0, `distro pinned at ${args[0]}`);
  }
  case 'status': {
    if (!fs.existsSync(file)) exit(0, 'Not an astro-conversion project — run /astro-conversion:preflight.');
    const state = load();
    const { rows, gates, next } = describe(state);
    const out = [`${state.site.origin} — astro-conversion ${state.pluginVersion}`, ''];
    for (const g of gates) out.push(`Waiting for your approval (${g.gate.id}): ${g.gate.ask}${g.evidence ? ` — see ${g.evidence}` : ''}`);
    out.push(next ? `Next command: ${next}` : gates.length ? 'Next command: none until the gate above is approved.' : 'Nothing left to run.', '');
    for (const r of rows) {
      const detail = r.summary ? ` — ${r.summary}` : '';
      const date = r.finishedAt && (r.status === 'done' || r.status === 'skipped') ? ` (${r.finishedAt.slice(0, 10)})` : '';
      out.push(`${r.words.padEnd(26)} ${r.id}${detail}${date}`);
    }
    exit(0, out.join('\n'));
  }
  default:
    exit(1, 'Usage: node state.mjs init|validate|require|start|finish|gate|approve|fail|skip|distro|scope|status … (see the header of this file)');
}
