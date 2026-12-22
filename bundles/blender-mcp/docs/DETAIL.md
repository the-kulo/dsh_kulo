![DSH agent talks to the Blender MCP server, which drives Blender through its addon socket](preview.svg)

## What it does

This bundle inserts one `@deepseek-ai/dsh-mcp-manager/server` row named `blender`, so it is managed like any custom MCP server: it appears under **Plugins → Connectors → Custom MCP servers**, where it can be switched on or off, edited, tested, or deleted. The server is [`mcp-for-blender`](https://github.com/ahujasid/mcp-for-blender) (formerly `blender-mcp`), installed with `uv tool install --python 3.11 mcp-for-blender` and started directly as `%USERPROFILE%\.local\bin\mcp-for-blender.exe`. Running the installed executable (instead of `uvx mcp-for-blender`) keeps startup off the package index and proxy, so a stopped proxy no longer fails the server; earlier versions also needed `uvx --python 3.11 mcp-for-blender`, `UV_PYTHON_PREFERENCE: only-managed` to keep uv off conda, plus proxy environment variables for the index fetch. Its tools appear to the agent as `mcp__blender__<tool>`, for example `mcp__blender__get_scene_info`, `mcp__blender__execute_blender_code`, and `mcp__blender__look`.

## How it connects

The MCP server bridges to a Blender addon over a local socket on `127.0.0.1:9876`. The addon must be installed in Blender (bundled with `uvx mcp-for-blender install-addon`, enabled as **Interface: MCP for Blender** in Edit → Preferences → Add-ons). Newer addon versions start their socket server when Blender opens; otherwise start it from the **MCP for Blender** tab in the 3D viewport sidebar (press N).

To upgrade the server later, run `uv tool upgrade mcp-for-blender` (with the index mirror and proxy as needed for the download); the DSH row needs no change.
