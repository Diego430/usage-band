import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Task } from '../types'
import { duration, isCodeFile, isTestCommand, layout, testResult, timeToLimit } from './format'
import type { Limit, Part } from './format'

const EMPTY: Task = { busyMs: 0, tests: null }
const task = atom({ plugin: 'usage-band', key: 'task' } as const, EMPTY)
// Claude's own usage page calls the 5-hour and 7-day windows session and week.
const WINDOWS: Record<string, Pick<Limit, 'label' | 'short'>> = {
  five_hour: { label: 'Session', short: '5h' },
  seven_day: { label: 'Week', short: '7d' },
}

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
    const limits = rateLimits.flatMap((l): Limit[] => {
      const names = WINDOWS[l.kind]
      if (names === undefined) return []
      const left = l.resetsAt === undefined ? undefined : Date.parse(l.resetsAt) - now
      // Past its reset the last reading is void: the window starts again from zero.
      const isOver = left !== undefined && left <= 0
      const toLimit = l.kind === 'five_hour' && left !== undefined && !isOver ? timeToLimit(l.percentUsed, left) : undefined
      return [
        {
          ...names,
          used: isOver ? 0 : Math.round(l.percentUsed),
          reset: left === undefined || isOver ? undefined : duration(left),
          projection: toLimit === undefined ? undefined : duration(toLimit),
        },
      ]
    })
    if (context.percent !== undefined) limits.push({ label: 'Context', short: 'ctx', used: context.percent })
    if (limits.length === 0 && busyMs === 0 && tests === null) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const { usage, work } = layout(limits, busyMs, tests, e.props.bodyColumns)
    const group = (items: Part[][]) => (
      <Box flexDirection="row" gap={2}>
        {items.flatMap((parts, i) => [
          i > 0 && <Text dimColor>│</Text>,
          <Text>
            {parts.map(({ text, ...style }) => (
              <Text {...style}>{text}</Text>
            ))}
          </Text>,
        ])}
      </Box>
    )
    return (
      <Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" columnGap={2}>
        {group(usage)}
        {group(work)}
      </Box>
    )
  })
}
