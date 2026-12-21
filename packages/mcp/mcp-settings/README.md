# @deepseek-ai/dsh-mcp-settings

Settings-managed MCP servers. The service reads a server list from its own
volatile `servers` field, contributes every enabled entry to
[`@deepseek-ai/dsh-mcp-manager`](../mcp-manager/README.md), and publishes the
live catalog through the `mcp` Remote namespace for the Settings page.

The manager stays the single owner of connection lifecycle: it validates the
entry, mounts the `@deepseek-ai/dsh-mcp-client` instance, applies the client's
reconnect policy and tool naming, and reports connection status. This package
owns only what Settings needs on top of that: the declaration grammar and its
Settings-owned storage, canonical-identity reconciliation so an unchanged entry
keeps its live connection, per-server tool attribution, and the page's change
notifications.

## Configuration

```yaml
- id: mcp-settings
  name: '@deepseek-ai/dsh-mcp-settings'
```

The service declares `mcpManager` as a required injection, so it activates only
in a composition that also mounts `@deepseek-ai/dsh-mcp-manager` (the web
composition mounts both, the settings entry after the manager).

The `servers` field is volatile and is written by the Settings page, not by
hand. Each entry is either:

```yaml
servers:
  - name: filesystem            # [A-Za-z0-9_-]{1,32}, unique
    enabled: true
    transport: stdio
    command: npx
    args: ['-y', '@modelcontextprotocol/server-filesystem', '.']
    env: { API_KEY: '…' }
    cwd: ''
    toolCallTimeoutMs: 60000    # optional; omission keeps the client default
  - name: remote
    enabled: true
    transport: streamable-http
    url: https://example.com/mcp
    headers: { Authorization: 'Bearer …' }
```

A disabled entry stays configured but is not contributed, so the manager mounts
nothing for it. Writing the list does not remount this service; the reconciler
diffs declarations by canonical identity, so an unchanged server keeps its live
connection across a Settings write.

## Behavior

- **Contribute** — each enabled entry is registered with the manager under its
  `name`, which becomes the `mcp__<name>__` tool namespace. The manager mounts
  it with `failOnStartupError: false`, so a server that is down at startup keeps
  retrying instead of failing the Host.
- **State** — projected from the manager's live status: `connected` once the
  connection is up, `disconnected` while it is connecting, reconnecting, or
  waiting for credentials or authorization, `disabled` for an off entry, and
  `failed` when the manager refused the entry (an invalid declaration, or a name
  another plugin's server already holds) or reported a failed or unconfirmed
  connection. The status record carries that diagnostic as `error`.
- **Change notification** — `mcp/changed` is emitted after a reconcile, on a
  manager status change, and whenever the tool registry changes, so an open
  Settings page follows a server that connects on a later retry.

## Model Experience

This package adds no prompt section, tool, or session event of its own. The
tools it contributes are exactly the ones the manager's `mcp-client` instance
registers from the same declaration; server instructions and resources ride the
existing MCP client seams. Token and KV-cache effects are therefore those of the
configured servers, not of this service.

## Known Limitations and Deferred Work

- **Global scope only.** Every session sees every enabled server; there is no
  per-Agent or per-preset selection. Per-agent MCP needs the session lifecycle
  seam this package deliberately does not own.
- **Name collisions are refused, not repaired.** A declaration whose `name`
  already belongs to a manager-configured or plugin-registered server reads as
  `failed` until the entry is renamed or the other server goes away.
- **No runtime test action.** The page can add, edit, enable, and remove
  servers, but cannot invoke a tool; verification is the tool appearing in a
  session, or a `mcpManager.probe` call.
