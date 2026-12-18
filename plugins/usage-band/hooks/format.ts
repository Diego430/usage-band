import type { Tests } from '../types'

// Only where a command starts, so `cat vitest.config.ts` or `grep jest` is not a test run.
const TEST_COMMAND =
  /(?:^|[;&|\n(])\s*(?:\w+=\S+\s+)*(?:(?:npm|pnpm|yarn|bun)(?: run)? test|(?:(?:npx|pnpm|yarn|bunx)(?: exec| dlx)? )?(?:jest|vitest|playwright test)|pytest|python3? -m pytest|go test|cargo test|dotnet test|node --test|deno test|phpunit|make test)\b/

const CODE_FILE = /\.(?:[cm]?[jt]sx?|json|css|scss|py|php|go|rs|java|cs|rb|vue|svelte|sql)$/i

export const isTestCommand = (command: string) => TEST_COMMAND.test(command)
export const isCodeFile = (path: string) => CODE_FILE.test(path)

/** Reads the outcome of a test run from its output and from whether the command failed. */
export function testResult(output: string, isError: boolean): Tests {
  const text = output.replace(/\x1b\[[0-9;]*m/g, '')
  // Vitest and Jest also count files ("Test Files 3 passed"): their "Tests" line is the one that counts tests.
  const summary = /^\s*Tests:?\s+(.*\d+ (?:passed|failed).*)$/m.exec(text)?.[1] ?? text
  const count = (word: RegExp) => {
    const found = word.exec(summary)?.[1]
    return found === undefined ? undefined : Number(found)
  }
  const passed = count(/(\d+) (?:passed|passing)\b/)
  const failed = count(/(\d+) (?:failed|failing)\b/)
  // `pnpm test | tail` exits 0 even when tests fail, so the failed count decides too.
  return { state: isError || (failed ?? 0) > 0 ? 'fail' : 'pass', passed, failed }
}

/** A duration with its two largest units: `3d 4h`, `2h 10m`, `12m 30s`, `45s`. */
export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const [d, h, m] = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60]
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`
}

const SESSION_MS = 5 * 3_600_000

/**
 * Time until the 5-hour window is used up at its average pace so far, or undefined when it resets first.
 * Under 15 minutes or 5% there is too little to project from.
 */
export function timeToLimit(percentUsed: number, leftMs: number): number | undefined {
  const elapsed = SESSION_MS - leftMs
  if (elapsed < 900_000 || percentUsed < 5 || percentUsed >= 100) return undefined
  const toLimit = ((100 - percentUsed) * elapsed) / percentUsed
  return toLimit < leftMs ? toLimit : undefined
}

export type Part = { text: string; color?: 'success' | 'warning' | 'error'; bold?: boolean; dimColor?: boolean }
export type Limit = { label: string; short: string; used: number; reset?: string; projection?: string }
export type Groups = { usage: Part[][]; work: Part[][] }

const level = (percent: number) => (percent >= 95 ? 'error' : percent >= 80 ? 'warning' : undefined)

function testsPart({ state, passed, failed }: Tests, isShort: boolean): Part {
  if (state === 'stale') return { text: isShort ? 'Tests outdated' : 'Code changed since last tests', dimColor: true }
  const [mark, count, color] = state === 'pass' ? (['✓', passed, 'success'] as const) : (['✗', failed, 'error'] as const)
  if (count === undefined) return { text: `${mark} tests ${state === 'pass' ? 'passed' : 'failed'}`, color }
  return { text: isShort ? `${mark} ${count}` : `${mark} ${count} tests ${state === 'pass' ? 'passed' : 'failed'}`, color }
}

/** Cells between two items of a group (`  │  `), and the least between the two groups. */
const SEPARATOR = 5
const GROUP_GAP = 2

const width = (items: Part[][]) =>
  items.flat().reduce((sum, p) => sum + p.text.length, 0) + SEPARATOR * Math.max(0, items.length - 1)

/**
 * The row's items, with as much detail as fits in `columns`. Short of room it drops the work time, then the resets,
 * then shortens the texts and the labels, and drops the projection last.
 */
export function layout(limits: Limit[], busyMs: number, tests: Tests | null, columns: number): Groups {
  const at = (cut: number): Groups => ({
    usage: limits.map(l => [
      { text: `${cut < 4 ? l.label : l.short} `, dimColor: true },
      { text: `${l.used}%`, bold: true, color: level(l.used) },
      ...(l.reset !== undefined && cut < 2 ? [{ text: ` ↻ ${l.reset}`, dimColor: true }] : []),
      ...(l.projection !== undefined && cut < 5
        ? [{ text: ` ${cut < 3 ? 'limit in ' : ''}~${l.projection}`, color: 'warning' as const }]
        : []),
    ]),
    work: [
      ...(busyMs > 0 && cut < 1 ? [[{ text: `Worked ${duration(busyMs)}`, dimColor: true }]] : []),
      ...(tests ? [[testsPart(tests, cut >= 3)]] : []),
    ],
  })
  for (let cut = 0; cut < 5; cut++) {
    const groups = at(cut)
    if (width(groups.usage) + GROUP_GAP + width(groups.work) <= columns) return groups
  }
  return at(5)
}
