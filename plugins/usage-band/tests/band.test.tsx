import { expect, mock, test } from 'claude-code/testing'

import { duration, isTestCommand, layout, testResult, timeToLimit } from '../hooks/format'

const BAND = {
  plugin: 'usage-band',
  component: 'AbovePrompt',
  surface: 'vscode',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, bodyColumns: 120, maxRows: 10, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

test('test commands and their results', () => {
  for (const c of ['pnpm test:int', 'cd app && npx vitest run', 'CI=1 pnpm exec vitest', 'npm run test']) expect(isTestCommand(c)).toBe(true)
  for (const c of ['cat vitest.config.ts', 'grep -rn jest src', 'pnpm lint']) expect(isTestCommand(c)).toBe(false)
  expect(testResult(' Test Files  3 passed (3)\n      Tests  34 passed (34)', false)).toEqual({ state: 'pass', passed: 34, failed: undefined })
  expect(testResult(' Test Files  1 failed (3)\n      Tests  2 failed | 32 passed (34)', false)).toEqual({ state: 'fail', passed: 32, failed: 2 })
  expect(duration(7_800_000)).toBe('2h 10m')
  expect(duration(273_600_000)).toBe('3d 4h')
})

test('the projection shows only when the limit comes before the reset', () => {
  const hour = 3_600_000
  expect(timeToLimit(60, 3 * hour)).toBe((4 / 3) * hour)
  expect(timeToLimit(30, 3 * hour)).toBe(undefined)
  expect(timeToLimit(20, 4.9 * hour)).toBe(undefined)
  expect(timeToLimit(100, hour)).toBe(undefined)
})

test('details go one by one as the row gets narrower', () => {
  const limits = [
    { label: 'Session', short: '5h', used: 96, reset: '3h 0m', projection: '1h 20m' },
    { label: 'Week', short: '7d', used: 80, reset: '3d 4h' },
    { label: 'Context', short: 'ctx', used: 62 },
  ]
  const row = (columns: number) => {
    const { usage, work } = layout(limits, 750_000, { state: 'pass', passed: 34 }, columns)
    const join = (items: typeof usage) => items.map(parts => parts.map(p => p.text).join('')).join('  │  ')
    return `${join(usage)}  ${join(work)}`
  }
  const full = 'Session 96% ↻ 3h 0m limit in ~1h 20m  │  Week 80% ↻ 3d 4h  │  Context 62%  Worked 12m 30s  │  ✓ 34 tests passed'
  expect(row(full.length)).toBe(full)
  expect(row(full.length - 1)).toBe('Session 96% ↻ 3h 0m limit in ~1h 20m  │  Week 80% ↻ 3d 4h  │  Context 62%  ✓ 34 tests passed')
  expect(row(80)).toBe('Session 96% limit in ~1h 20m  │  Week 80%  │  Context 62%  ✓ 34 tests passed')
  expect(row(60)).toBe('Session 96% ~1h 20m  │  Week 80%  │  Context 62%  ✓ 34')
  expect(row(50)).toBe('5h 96% ~1h 20m  │  7d 80%  │  ctx 62%  ✓ 34')
  expect(row(39)).toBe('5h 96%  │  7d 80%  │  ctx 62%  ✓ 34')
  expect(layout(limits, 0, null, 120).usage.map(parts => parts[1]?.color)).toEqual(['error', 'warning', undefined])
})

test('the row shows limits, work time and tests', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-12-18T12:00:00Z') })
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 200000, percent: 62 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 85, resetsAt: '2026-12-18T14:10:00Z' },
        { kind: 'seven_day', percentUsed: 41, resetsAt: '2026-12-18T11:00:00Z' },
      ],
    },
  }))
  on('turn.complete', () => ({ text: '' }))
  on('tool.call', (_, e) => ({ result: {}, text: e.tool === 'PowerShell' ? 'Tests  34 passed (34)' : '' }))

  await $.turn.complete({ answer: '', durationMs: 90_000, isAborted: false, turnId: 't', reason: 'answer' })
  await $.tool.call({ tool: 'PowerShell', command: 'pnpm test:int' })
  const ui = await $.ui.mount(BAND)
  for (const text of [/Session 85% ↻ 2h 10m limit in ~30m 0s/, /│/, /Context 62%/, /Week 0%/, /Worked 1m 30s/, /34 tests passed/]) {
    expect(await ui.find({ type: 'Text', text })).toBeDefined()
  }
  await ui.unmount()

  await $.tool.call({ tool: 'Write', file_path: '/a.ts', content: '' })
  const after = await $.ui.mount(BAND)
  expect(await after.find({ type: 'Text', text: /Code changed/ })).toBeDefined()
  await after.unmount()
})
