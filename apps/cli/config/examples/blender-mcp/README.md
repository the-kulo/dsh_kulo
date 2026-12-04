# Blender MCP example

Opt-in reference configuration for [BlendMCP](https://github.com/owenpkent/blendmcp),
a telemetry-free MCP server for Blender. It mounts the server through
`@deepseek-ai/dsh-mcp-client`, so its tools appear in sessions as
`mcp__blender__<tool>`.

- `blender.cordis.yml` — Windows (`uvx` is a `.cmd` shim, so stdio uses `cmd /c`).
- `blender-unix.cordis.yml` — macOS and Linux.

## Prerequisites

DSH starts the MCP server process but does not install Blender, run a package
manager, or launch Blender.

1. Install [uv](https://docs.astral.sh/uv/getting-started/installation/).
2. Install the server and its Blender add-on:
   `uv tool install blendmcp`, then `blendmcp install-addon`.
3. Start Blender 4.5 or newer, enable `Interface: BlendMCP` in
   Edit → Preferences → Add-ons, open the 3D View sidebar with `N`, and click
   **Connect to Claude** in the BlendMCP tab.

## Use

Copy the platform file into a profile's `cordis.yml` (or a bundle patch) and
restart the Host. Keep `serverName: blender`; it owns the `mcp__blender__`
tool namespace.

To add the same server from the Settings page instead, open Settings → MCP →
Add server, choose the local-command transport, and fill in `blender` /
`cmd /c uvx blendmcp` (Windows) or `blender` / `uvx blendmcp` (macOS/Linux).
Set **Timeout** to `300000` there: the Settings form writes the same
`toolCallTimeoutMs` the example sets, and the page does not show servers that
`cordis.yml` mounts directly.

The add-on listens on `localhost:9876` by default. Set `BLENDER_HOST` or
`BLENDER_PORT` in the `env` block to change that.

## Verify

Ask the agent to call `mcp__blender__get_blender_status`. It reports the
connection state and whether the add-on is out of date. A server that is down
at Host start is not fatal: `failOnStartupError: false` lets the client keep
retrying, and the tools appear once Blender connects.

## Security

The server can execute arbitrary Python inside Blender. Only connect trusted
agents, and save the `.blend` file before letting an agent edit it. Renders and
physics bakes can take minutes; `toolCallTimeoutMs` is raised to 300000 for
that reason.
