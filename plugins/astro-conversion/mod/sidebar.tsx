// The status sidebar (PRD §8, D12): opens at session start, shows every step of the
// conversion from .astro-conversion/state.json, and redraws when that file changes.
// Read-only: it never runs commands, approves gates or writes files.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { describe } from '../scripts/lib/steps.mjs'
import type { GateRow, Row } from '../scripts/lib/steps.mjs'
import type { SidebarFile } from '../types'

const PANE = 'astro-conversion'
const POLL_MS = 2000
const file = atom({ plugin: 'astro-conversion', key: 'file' } as const, { text: null, mtimeMs: 0 } as SidebarFile)

const ICONS: Record<string, string> = {
  done: '✓',
  'awaiting-approval': '?',
  running: '▶',
  next: '→',
  'not-started': '·',
  skipped: '–',
  failed: '✗',
}

type View = { origin: string; rows: Row[]; gates: GateRow[]; next: string | null } | { error: string } | null

function view(text: string | null): View {
  if (text === null) return null
  try {
    const state = JSON.parse(text)
    const { rows, gates, next } = describe(state)
    return { origin: state.site?.origin ?? '', rows, gates, next }
  } catch (e) {
    return { error: `state.json cannot be read: ${(e as Error).message}` }
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const root = await $.session.root()
    const sep = root.includes('\\') ? '\\' : '/'
    const path = [root, '.astro-conversion', 'state.json'].join(sep)

    const refresh = async () => {
      const stat = await $.fs.stat(path).catch(() => undefined)
      const was = await read($, file)
      if (!stat) {
        if (was.text !== null) await update($, file, () => ({ text: null, mtimeMs: 0 }))
        return
      }
      if (stat.mtimeMs === was.mtimeMs && was.text !== null) return
      const text = await $.fs.read(path).catch(() => null)
      await update($, file, () => ({ text, mtimeMs: stat.mtimeMs }))
    }

    await refresh()
    $.clock.every(POLL_MS, () => void refresh())
    void $.ui.open({ id: PANE, title: 'Conversion' })

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const v = view((await read($, file)).text)

    if (v === null) {
      return <Text>Not an astro-conversion project — run /astro-conversion:preflight.</Text>
    }
    if ('error' in v) return <Text>{v.error}</Text>

    return (
      <Box flexDirection="column">
        <Text dimColor>{v.origin}</Text>
        {v.gates.map(g => (
          <Box flexDirection="column" marginTop={1}>
            <Text bold>Waiting for your approval ({g.gate.id})</Text>
            <Text>{g.gate.ask}</Text>
            {g.evidence && <Text dimColor>See {g.evidence}</Text>}
            <Text dimColor>Reply "approve {g.gate.id}" in the chat, or say what to change.</Text>
          </Box>
        ))}
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Next command</Text>
          <Text>{v.next ?? (v.gates.length ? 'None until the gate above is approved.' : 'Nothing left to run.')}</Text>
        </Box>
        <Box flexDirection="column" marginTop={1}>
          {v.rows.map(r => (
            <Box flexDirection="column">
              <Text bold={r.shown === 'next' || r.shown === 'awaiting-approval'} dimColor={r.shown === 'skipped'}>
                {ICONS[r.shown]} {r.id} — {r.words}
              </Text>
              {r.summary && (r.status === 'done' || r.status === 'skipped' || r.status === 'failed') && (
                <Text dimColor>
                  {'   '}{r.summary}{r.finishedAt && r.status === 'done' ? ` (${r.finishedAt.slice(0, 10)})` : ''}
                </Text>
              )}
            </Box>
          ))}
        </Box>
      </Box>
    )
  })
}
