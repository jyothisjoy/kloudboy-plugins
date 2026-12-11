import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'astro-conversion',
  component: 'Pane',
  requestId: 'astro-conversion',
  props: {
    title: 'Conversion',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const STATE = JSON.stringify({
  schemaVersion: 1,
  plugin: 'astro-conversion',
  pluginVersion: '0.4.0',
  site: { origin: 'https://hotel.example' },
  scope: { comments: false },
  steps: [
    { id: 'preflight', status: 'done', summary: '6 of 10 inputs received', finishedAt: '2026-12-11T10:00:00+05:30' },
    { id: 'scope', status: 'awaiting-approval', gate: { id: 'scope', ask: 'Approve the feature answers' }, evidence: 'docs/scope.md' },
    { id: 'integrate:comments', status: 'skipped', summary: 'scope: not needed' },
  ],
})

function engine(on: any, file: string | null) {
  on('session.root', () => ({ value: '/project' }))
  on('clock.every', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.stat', () => (file === null ? { deny: 'stat failed: ENOENT' } : { value: { kind: 'file', size: file.length, mtimeMs: 1, isLink: false } }))
  on('fs.read', () => ({ value: file }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
}

test('without a state file it says how to start', async ($, on) => {
  engine(on, null)
  await $.session.start({ cwd: '/project', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Not an astro-conversion project/ }))?.text).toContain('/astro-conversion:preflight')
  await ui.unmount()
})

test('it shows the open gate, the steps in words and skipped rows', async ($, on) => {
  engine(on, STATE)
  await $.session.start({ cwd: '/project', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Waiting for your approval \(scope\)/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /See docs\/scope.md/ })).toBeTruthy()
  expect((await ui.find({ type: 'Text', text: /preflight/ }))?.text).toContain('Done')
  expect((await ui.find({ type: 'Text', text: /integrate:comments/ }))?.text).toContain('Skipped')
  expect(await ui.find({ type: 'Text', text: /None until the gate above is approved/ })).toBeTruthy()
  await ui.unmount()
})
