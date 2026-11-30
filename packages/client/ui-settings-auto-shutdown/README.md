# @deepseek-ai/dsh-client-ui-settings-auto-shutdown

General settings card for the Host auto-shutdown plugin: one switch arms the
watch, two number fields set the idle window and the shutdown countdown, and a
second switch keeps the command in dry run. The card appears only while the Host
serves the `auto-shutdown` configuration namespace.

## What it does

- **One row group in General settings** — registers a `settings.general.item`
  contribution through `configForms.whileServed(['auto-shutdown'])`, so a
  deployment that never mounts the Host plugin shows no trace of the card.
- **Immediate writes** — the switches write on toggle and each number field
  commits on blur or Enter, all through the shared `ConfigForm`; there is no
  separate save action, and the settings transport orders queued writes.
- **Persistent outcome notice** — a `shell.overlay` toast reports the latest
  write as saved or failed after the panel closes.
- **No subscription machinery in components** — values arrive as bound
  `use<Name>` selector hooks over the form and mutation snapshots; copy lives in
  typed `en`/`zh` dictionaries.

## Configuration contract

The card reads and writes the Host entry `auto-shutdown` with these fields:
`armed`, `idleMs` (shown in minutes), `graceSeconds`, `dryRun`. `requireWork`
and the command override stay at their Host defaults and are not exposed. For a
write to be accepted live, the Host Config fields must be declared volatile;
see `@deepseek-ai/dsh-experimental-auto-shutdown`.

## Model Experience

This package is presentation-only. It adds no session events, no model-visible
input, and no token or KV-cache effect. Settings reads and writes travel the
`settings` Remote namespace and are never written into the Session log.

## Known Limitations and Deferred Work

- Values cannot be edited from this card until the Host resolves its section;
  controls stay disabled while loading or when the document is read-only.
- The idle window is entered in whole minutes, so sub-minute `idleMs` values are
  rounded on commit.
- A number field commits only on blur or Enter; an empty or non-numeric draft is
  discarded without a write.
