// The ordered steps of a conversion (PRD §6) and how to read a state file.
// Pure JavaScript, no Node imports: scripts/state.mjs and the sidebar mod both import it.

export const FEATURES = ['forms', 'popups', 'mirai', '123compare', 'search', 'analytics', 'rss', 'comments'];
export const BUILD_GROUPS = ['home', 'content', 'pages'];
export const STATUSES = ['not-started', 'running', 'awaiting-approval', 'done', 'failed', 'skipped'];

const linear = [
  { id: 'preflight', gate: 'inputs' },
  { id: 'scope', gate: 'scope' },
  { id: 'inventory', gate: null },
  { id: 'url-decisions', gate: 'G1' },
  { id: 'design-reference', gate: 'G2' },
  { id: 'brief', gate: 'G3-G5' },
  { id: 'setup', gate: null },
  { id: 'migrate', gate: 'content-review' },
  ...BUILD_GROUPS.map((g) => ({ id: `build:${g}`, gate: `G6-${g}` })),
];
const integrate = FEATURES.map((f) => ({ id: `integrate:${f}`, gate: `test-${f}`, requires: ['build:pages'] }));
const tail = [
  { id: 'harden', gate: null, requires: integrate.map((s) => s.id) },
  { id: 'deploy', gate: 'G7' },
  { id: 'review', gate: 'ready' },
  { id: 'launch', gate: 'G8' },
  { id: 'after-launch', gate: null },
];

// Each step requires the step before it unless it says otherwise.
export const STEPS = [...linear, ...integrate, ...tail].map((s, i, all) => ({
  ...s,
  requires: s.requires ?? (i === 0 ? [] : [all[i - 1].id]),
}));

export const stepById = (id) => STEPS.find((s) => s.id === id);
export const stepByGate = (gate) => STEPS.find((s) => s.gate === gate);

export function commandFor(id) {
  const [cmd, arg] = id.split(':');
  return `/astro-conversion:${cmd}${arg ? ` ${arg}` : ''}`;
}

const isSettled = (status) => status === 'done' || status === 'skipped';

export const WORDS = {
  done: 'Done',
  'awaiting-approval': 'Waiting for your approval',
  running: 'Running',
  next: 'Next',
  'not-started': 'Not started',
  skipped: 'Skipped',
  failed: 'Failed',
};

// What a command needs before it may run: [] when it may run, else the unsettled prerequisites.
export function missingFor(state, id) {
  const def = stepById(id);
  if (!def) throw new Error(`unknown step "${id}"`);
  const statusOf = (sid) => state.steps.find((s) => s.id === sid)?.status ?? 'not-started';
  return def.requires.filter((r) => !isSettled(statusOf(r)));
}

// Rows for the sidebar and `status`: every step in order, its state in words, the next command and any open gates.
export function describe(state) {
  const rows = STEPS.map((def) => {
    const entry = state.steps.find((s) => s.id === def.id) ?? { id: def.id, status: 'not-started' };
    const runnable = (entry.status === 'not-started' || entry.status === 'failed') && missingFor(state, def.id).length === 0;
    const shown = entry.status === 'not-started' && runnable ? 'next' : entry.status;
    return { ...entry, id: def.id, command: commandFor(def.id), shown, words: WORDS[shown], runnable };
  });
  const gates = rows.filter((r) => r.status === 'awaiting-approval' && r.gate);
  const next = rows.find((r) => r.runnable) ?? null;
  return { rows, gates, next: next && next.command };
}
