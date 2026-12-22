![DSH agent talks to the Blender MCP server, which drives Blender through its addon socket](preview.svg)

## What it does

This bundle inserts one `@deepseek-ai/dsh-mcp-manager/server` row named `blender`, so it is managed like any custom MCP server: it appears under **Plugins → Connectors → Custom MCP servers**, where it can be switched on or off, edited, tested, or deleted. The server is [`mcp-for-blender`](https://github.com/ahujasid/mcp-for-blender) (formerly `blender-mcp`), launched with `uvx --python 3.11 mcp-for-blender`. Its tools appear to the agent as `mcp__blender__<tool>`, for example `mcp__blender__get_scene_info`, `mcp__blender__execute_blender_code`, and `mcp__blender__look`.

## How it connects

The MCP server bridges to a Blender addon over a local socket on `127.0.0.1:9876`. The addon must be installed in Blender (bundled with `uvx mcp-for-blender install-addon`, enabled as **Interface: MCP for Blender** in Edit → Preferences → Add-ons). Newer addon versions start their socket server when Blender opens; otherwise start it from the **MCP for Blender** tab in the 3D viewport sidebar (press N).

`UV_PYTHON_PREFERENCE: only-managed` keeps `uv` from picking the machine's conda interpreter, per the upstream recommendation for conda machines.
