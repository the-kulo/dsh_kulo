# @deepseek-ai/dsh-client-ui-git

Right-sidebar Git panel and settings section for the DeepSeek Harness web client:
bind a workspace directory to a remote git repository, browse working-tree
changes, view recent commits, commit on demand, publish the active branch, and
promote it along the binding's branch chain.

## What it does

- **Sidebar tab** — registers a `sidebar.right.pane.tab` contribution that opens
  the git panel for the selected workspace. The binding form takes a
  comma-separated branch chain; once bound, the panel shows the promotion chain
  with the active branch highlighted, promotes into the next entry, switches to
  another chain branch, commits the working tree with a typed message, and
  toggles auto-commit/auto-push beside a push action. Failed commands are
  reported inline, so the tree and chain stay usable.
- **Settings section** — registers a `settings.section` contribution for
  choosing a workspace (bound ones are marked in the picker, with a bound
  count), editing a bound workspace's remote URL and ordered branch chain
  through the dedicated non-destructive updates, toggling the commit/push
  policies and the new-session full-access policy, and promoting, pushing,
  re-checking out, or unbinding.
- **Live status** — follows the Host `git` Remote namespace through the
  reconnecting `gitPanel` client service and renders the projected status view.

## Model Experience

This package is presentation-only. It adds no session events, no model-visible
input, and no token or KV-cache effect. Git status, binding state, and commit
history reach the browser through the `git` Remote namespace and are never
written into the Session log.

The section's commands act on the workspace the section selected: each command
follows that workspace first, and `follow` keeps the live stream when it already
targets the same workspace, so repeated renders and the sidebar tab's own
follows never reopen the stream or mis-target a command.

## Known Limitations and Deferred Work

- The panel stages and commits all working-tree changes; per-file staging and
  hunk selection are deferred.
- Conflict resolution is displayed as a file state only; no merge UI is provided.
- Commits stay local unless the binding enables auto-push or the user pushes by
  hand; pull and fetch are deferred to a future consumer.
- The relative commit timestamp is not localized; only the bare date fallback is
  locale-independent.
- Locale copy lives in inline dictionaries (`src/client/locales.ts` and
  `src/client/settings/locales.ts`); the package ships no `locale/*.json` plugin
  metadata, so the plugin title is not localized.
