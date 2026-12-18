import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Task } from '../types'
import { duration, isCodeFile, isTestCommand, testResult, timeToLimit } from './format'

const EMPTY: Task = { busyMs: 0, tests: null }
const task = atom({ plugin: 'usage-band', key: 'task' } as const, EMPTY)
// Claude's own usage page calls the 5-hour and 7-day windows session and week.
const WINDOWS: Record<string, string> = { five_hour: 'Session', seven_day: 'Week' }

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // Keeps the time to the reset right while the session is idle.
    $.clock.every(60_000, () => $.ui.invalidate('ui.render'))
    return next(e)
  })

  on('session.measure', ($, e, next) => {
    $.ui.invalidate('ui.render')
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') await update($, task, () => EMPTY)
    return next(e)
  })

  // Subagent turns count too, as work done. `lasts` brings the values back when the session is resumed.
  on('turn.complete', async ($, e, next) => {
    await update($, task, t => ({ ...t, busyMs: t.busyMs + e.durationMs }), { lasts: 'transcript' })
    return next(e)
  })

  on('tool.call', { tool: ['Bash', 'PowerShell'] }, async ($, e, next) => {
    const ran = await next(e)
    // A background run answers before its tests finish.
    if (ran.deny === undefined && !e.run_in_background && isTestCommand(e.command)) {
      const tests = testResult(ran.text ?? '', ran.isError === true)
      await update($, task, t => ({ ...t, tests }), { lasts: 'transcript' })
    }
    return ran
  })

  on('tool.call', { tool: ['Edit', 'Write'] }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && !ran.isError && isCodeFile(e.file_path)) {
      await update($, task, t => (t.tests ? { ...t, tests: { ...t.tests, state: 'stale' as const } } : t), { lasts: 'transcript' })
    }
    return ran
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { busyMs, tests } = await read($, task)
    const now = await $.clock.now()
    const { context, rateLimits } = await $.session.usage()
    const limits = rateLimits.flatMap(l => {
      const label = WINDOWS[l.kind]
      if (label === undefined) return []
      const left = l.resetsAt === undefined ? undefined : Date.parse(l.resetsAt) - now
      // Past its reset the last reading is void: the window starts again from zero.
      const isOver = left !== undefined && left <= 0
      const toLimit = l.kind === 'five_hour' && left !== undefined && !isOver ? timeToLimit(l.percentUsed, left) : undefined
      return [
        {
          label,
          used: isOver ? 0 : Math.round(l.percentUsed),
          reset: left === undefined || isOver ? '' : ` · ↻ ${duration(left)}`,
          projection: toLimit === undefined ? '' : ` · limit in ~${duration(toLimit)}`,
        },
      ]
    })
    if (limits.length === 0 && context.percent === undefined && busyMs === 0 && tests === null) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row" gap={2}>
        {limits.map(l => (
          <Text color={l.used >= 80 ? 'warning' : undefined}>
            {l.label} {l.used}% used<Text dimColor>{l.reset}</Text>
            {l.projection !== '' && <Text color="warning">{l.projection}</Text>}
          </Text>
        ))}
        {context.percent !== undefined && (
          <Text color={context.percent >= 80 ? 'warning' : undefined}>Context {context.percent}%</Text>
        )}
        {busyMs > 0 && <Text dimColor>Worked {duration(busyMs)}</Text>}
        {tests?.state === 'pass' && <Text color="success">✓ {tests.passed ?? ''} tests passed</Text>}
        {tests?.state === 'fail' && <Text color="error">✗ {tests.failed ?? ''} tests failed</Text>}
        {tests?.state === 'stale' && <Text dimColor>Code changed since last tests</Text>}
      </Box>
    )
  })
}
