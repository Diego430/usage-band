export type Tests = { state: 'pass' | 'fail' | 'stale'; passed?: number; failed?: number }

export type Task = { busyMs: number; tests: Tests | null }

declare module 'claude-code' {
  interface PluginState {
    'usage-band': { task: Task }
  }
}
