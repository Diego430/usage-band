# Usage Band

A Claude Code plugin that adds one row above the prompt with your usage limits and the state of the current session.

```text
Session 60% ↻ 3h 0m limit in ~1h 20m  │  Week 41% ↻ 3d 4h  │  Context 62%      Worked 12m 30s  │  ✓ 34 tests passed
```

## Install

Run these commands in Claude Code:

```text
/plugin marketplace add Diego430/usage-band
/plugin install usage-band@usage-band
```

Then start a new session and send a message. Limits and context appear after the first response.

The plugin was developed and tested on Claude Code 2.1.352. It uses hooks modules, which older versions may not support.

## What it shows

| Value | Meaning |
|---|---|
| `Session 60% ↻ 3h 0m` | Share of the 5-hour limit you have used, and the time to its reset |
| `limit in ~1h 20m` | Shown only when, at your current pace, you would reach the session limit before it resets |
| `Week 41% ↻ 3d 4h` | Share of the 7-day limit you have used, and the time to its reset |
| `Context 62%` | How full the model's context window is |
| `Worked 12m 30s` | Time Claude spent working in this session, subagents included |
| `✓ 34 tests passed` | Result of the last test run. It becomes `Code changed since last tests` when Claude edits code afterwards |

Limits and context turn yellow at 80% and red at 95%. `/clear` resets the work time and the test result.

When the row is too narrow, it drops the work time first, then the reset times. It then shortens the texts and labels (`5h`, `7d`, `ctx`), and drops the projection last.

## Good to know

- The session and week limits need a Claude subscription. With API billing, the row shows the other values only.
- The projection uses your average pace since the 5-hour window started, so it reacts slowly to a sudden burst. It stays hidden for the first 15 minutes and below 5% used.
- Test results come from runs Claude starts in the foreground through Bash or PowerShell, with common runners such as Vitest, Jest, Playwright, pytest, `go test`, and `cargo test`. Tests you run in your own terminal are not counted.
- Subagents that work in parallel each add their own time, so the work time can exceed the time that passed.
- The plugin makes no network requests. It keeps its values in the Claude Code session.

## Develop

```text
claude --plugin-dir plugins/usage-band
claude plugin validate plugins/usage-band
claude plugin test plugins/usage-band
```

## License

[MIT](LICENSE)
