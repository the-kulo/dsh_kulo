# @deepseek-ai/dsh-mcp-settings

Settings-managed MCP server connections. The service reads a server list from
its own volatile `servers` field, mounts one `@deepseek-ai/dsh-mcp-client`
instance per enabled entry at the global scope, and publishes the live catalog
through the `mcp` Remote namespace for the Settings page.

The client bridge stays the single owner of transports, tool naming, image
projection, and reconnection. This package only decides which declarations are
live, so a server keeps the same reconnect policy, tool prefix, and resource
registration it has when mounted from `cordis.yml`.

## Configuration

```yaml
- id: mcp-settings
  name: '@deepseek-ai/dsh-mcp-settings'
```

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

A disabled entry stays configured but is not mounted. Writing the list does not
remount this service; the reconciler diffs declarations by canonical identity,
so an unchanged server keeps its live connection across a Settings write.

## Behavior

- **Mount** — each enabled entry becomes a global `mcp-client` plugin instance
  with `failOnStartupError: false`, so a server that is down at startup keeps
  retrying instead of failing the Host.
- **State** — `connected` once the live connection has registered at least one
  tool, `disconnected` while it has none, `disabled` for an off entry, and
  `failed` when the mount was refused (invalid declaration or a `serverName`
  already taken by another client).
- **Change notification** — `mcp/changed` is emitted after a reconcile and
  whenever the tool registry changes, so an open Settings page follows a server
  that connects on a later retry.

## Model Experience

This package adds no prompt section, tool, or session event of its own. The
tools it mounts are exactly the ones `@deepseek-ai/dsh-mcp-client` registers
from the same declarations; server instructions and resources ride the
existing MCP client seams. Token and KV-cache effects are therefore those of
the configured servers, not of this service.

## Known Limitations and Deferred Work

- **Global scope only.** Every session sees every enabled server; there is no
  per-Agent or per-preset selection. Per-agent MCP needs the session lifecycle
  seam this package deliberately does not own.
- **Connection state is inferred from registered tools.** A connected server
  that exposes no tools reads as `disconnected`; the reconnect log remains the
  only detailed failure record.
- **No runtime test action.** The page can add, edit, enable, and remove
  servers, but cannot invoke a tool; verification is the tool appearing in a
  session.
