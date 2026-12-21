# @deepseek-ai/dsh-client-ui-settings-mcp

Settings MCP page. It lists the servers the Host `mcp-settings` service manages,
shows each server's live connection state and registered tools, and adds, edits,
enables, and removes declarations. The page is a presentation-only consumer of
the `mcp` Remote namespace.

## What it does

- **One `settings.section` entry** — registered through `ctx.slots.inject`, so it
  appears in the Settings nav rail between Skills and Token usage.
- **Live catalog** — `servers()` returns each declaration with its state and the
  tools the mounted client registered; the page re-reads on `mcp/changed`,
  which the Host emits after a reconcile and on every tool-registry change.
- **Whole-list writes** — add, edit, enable, and delete all send the complete
  declaration list through `setServers`; the Host validates it and diffs the
  mounted client instances, so an unchanged server keeps its connection.
- **Add/edit dialog** — name and transport are fixed once created; the stdio
  form carries command, arguments, environment, and working directory, and the
  HTTP form carries URL and headers. Both forms carry an optional per-call
  timeout in milliseconds; a blank field keeps the MCP client default.
  Environment and header lines are edited as `NAME=VALUE` / `Name: value` text.
- **No subscription machinery in components** — the Remote face arrives through
  the inject callbacks, and copy lives in typed `en`/`zh` dictionaries.

## Configuration contract

The page reads and writes the `servers` field of the Host entry `mcp-settings`
(see `@deepseek-ai/dsh-mcp-settings`). The entry must be mounted for the page to
have anything to show; the nav row appears with the section registration, and an
empty list renders the empty state.

## Model Experience

This package is presentation-only. It adds no session events, no model-visible
input, and no token or KV-cache effect. Reads and writes travel the `mcp` Remote
namespace and are never written into the Session log; the tools a server
registers are the model-visible effect, and they belong to
`@deepseek-ai/dsh-mcp-client`.

## Known Limitations and Deferred Work

- **Name and transport are immutable in the dialog.** Renaming or switching a
  server's transport means deleting and re-adding it, because both decide the
  tool namespace and the config shape.
- **Connection state is inferred from registered tools.** A connected server
  that exposes no tools reads as not connected.
- **No tool invocation from the page.** Verification is the tool appearing in a
  session; the page cannot call a tool or show its schema.
- **Headers and environment are plain text lines.** There is no secret masking;
  values are stored in the profile patch like any other MCP config.
