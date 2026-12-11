// Types for steps.mjs, for the sidebar mod.
export type StepStatus = 'not-started' | 'running' | 'awaiting-approval' | 'done' | 'failed' | 'skipped';
export type StepEntry = {
  id: string;
  status: StepStatus;
  gate?: { id: string; ask: string; approvedAt?: string; note?: string } | null;
  startedAt?: string;
  finishedAt?: string;
  summary?: string;
  evidence?: string;
};
export type StepDef = { id: string; gate: string | null; requires: string[] };
export type Row = StepEntry & { command: string; shown: StepStatus | 'next'; words: string; runnable: boolean };
export type GateRow = Row & { gate: { id: string; ask: string } };

export const FEATURES: string[];
export const BUILD_GROUPS: string[];
export const STATUSES: StepStatus[];
export const STEPS: StepDef[];
export const WORDS: Record<StepStatus | 'next', string>;
export function stepById(id: string): StepDef | undefined;
export function stepByGate(gate: string): StepDef | undefined;
export function commandFor(id: string): string;
export function missingFor(state: { steps: StepEntry[] }, id: string): string[];
export function describe(state: { steps: StepEntry[] }): { rows: Row[]; gates: GateRow[]; next: string | null };
