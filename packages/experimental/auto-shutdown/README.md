# @deepseek-ai/dsh-experimental-auto-shutdown

Armed whole-host shutdown after every agent and background job has been idle
for a stable window. Experimental and deployment-owned: load it from a profile
patch under the id `auto-shutdown`, then control it centrally from Settings.

## Installation

Build this package and add the Host entry to the selected profile's
`cordis.patch.yml` (not the running service while it is in use):

```yaml
- insert:
    - id: auto-shutdown
      name: "@deepseek-ai/dsh-experimental-auto-shutdown"
      config:
        armed: false
        dryRun: true
        idleMs: 300000
        graceSeconds: 60
        requireWork: true
```

Start the profile after the edit. The Web composition includes the companion
Settings card, which stays hidden until this Host entry is active. Verify the
logs with `dryRun: true` before switching dry-run off from Settings.

## Behavior

The watcher is active only while `armed` is true. It then observes the host:

- **Activity** — an agent turns `running`, or a background job registers,
  progresses, or stops. Activity records `sawWork`, moves the last-activity
  timestamp, and aborts an armed countdown.
- **Quiescence** — every live agent reaches `whenIdle()` with its
  `session.seq` unchanged, and no job is `running` or `stopping`. The `seq`
  check is load-bearing: a public `idle` status also covers maintenance tasks,
  so a bare status read would arm a shutdown during compaction.
- **Idle window** — once the host stays quiescent for `idleMs` after the last
  activity, the platform countdown arms.

Arming runs the platform command with its timeout (`shutdown.exe /s /t <n> /f`
on Windows). Any activity during the countdown aborts it (`shutdown.exe /a` on
Windows; other platforms have no abort verb and simply stop watching). A
failed command is logged and leaves the watch running.

## Settings

The primary control is **Settings → General → Auto shutdown**. The card appears
only when this Host entry is mounted under the id `auto-shutdown`. It controls
the whole Host, not the selected session, and changes apply immediately without
restarting sessions.

The card exposes the armed switch, idle window, countdown, and dry-run mode.
The same profile entry is available to every browser window and to `/shutdown`.

## `/shutdown` (optional debugging)

| Input | Effect |
|---|---|
| *(empty)* / `status` | Print the current armed state and settings. |
| `arm` / `on` | Persist `armed: true`. |
| `disarm` / `off` | Persist `armed: false` and stop every timer. |

The command and Settings card write the same profile entry. A failed write is
reported and does not claim to change the watch state.

`requireWork` (default true) keeps an idle-but-unused host alive: without an
observed turn or job in this process, quiescence never arms a shutdown.

## Configuration

Every key is optional; `!!js` expressions are allowed under `config`.

| Key | Default | Meaning |
|---|---|---|
| `armed` | `false` | Live watch switch shared by Settings and `/shutdown`. The human-presence gate. |
| `idleMs` | `300000` | Stable whole-host idle window before the countdown. |
| `graceSeconds` | `60` | Countdown the command arms and the cancellation window. |
| `dryRun` | `true` | Log the countdown instead of executing the command. |
| `requireWork` | `true` | Require an observed turn or job before shutdown. |
| `command` | platform default | Explicit shutdown argv; must implement its own timeout. |

## Model Experience

The watcher adds no prompt sections, tools, or session events. It reads agent
status and the job registry and writes nothing back, so it has no token or
KV-cache effect and is absent from the model transcript.

## Known Limitations and Deferred Work

- **Future scheduled reminders do not block shutdown.** A recurring or future
  schedule task is not host activity; the machine can power off before it comes
  due. Add a schedule-aware guard only when a deployment needs it.
- **Presence is a manual gate.** `armed` is a persisted live setting controlled
  from Settings or `/shutdown`; there is no input-idle probe or quiet-hours
  window. Forgetting to disarm leaves an unattended host free to power off.
- **Abort is Windows-only.** macOS and Linux have no supported cancel verb, so
  an armed countdown on those platforms cannot be retracted by the plugin.
- **Non-Windows commands are unverified here.** The `osascript` and `shutdown`
  defaults target their platforms' usual permissions and may need an explicit
  `command` override under polkit or SIP.
