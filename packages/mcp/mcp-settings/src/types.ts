/** JSON-safe records and events of the MCP settings Remote namespace. */
import type {} from '@deepseek-ai/dsh-typert-protocol'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** A server declaration violates the settings grammar; `field` names the offending member. */
    'mcp/invalid-server': { readonly field: string; readonly reason: string }
    /** Two configured servers share one `serverName`, which the tool namespace cannot represent twice. */
    'mcp/duplicate-name': { readonly name: string }
    /** The server list cannot be saved without the settings service and this service's profile entry. */
    'mcp/settings-unavailable': Record<string, never>
  }
}

/** Transport selection shared by the Settings declaration and the mcp-client config. */
export type McpServerTransport = 'stdio' | 'streamable-http'

/** One stdio MCP server declaration Settings manages. */
export interface StdioMcpServerSettings {
  /** Stable tool namespace, `[A-Za-z0-9_-]{1,32}`. */
  readonly name: string
  /** Whether this server is mounted; a disabled entry stays configured but disconnected. */
  readonly enabled: boolean
  /** Transport discriminator; stdio servers start one local child process. */
  readonly transport: 'stdio'
  /** Executable used to start the server. */
  readonly command: string
  /** Arguments passed directly, without shell interpolation. */
  readonly args: readonly string[]
  /** Extra environment variables merged on top of the scrubbed ambient environment. */
  readonly env: Readonly<Record<string, string>>
  /** Working directory for the child process; empty inherits the Host process directory. */
  readonly cwd: string
  /** Per-tool-call timeout in milliseconds; omission keeps the MCP client default. */
  readonly toolCallTimeoutMs?: number
}

/** One Streamable HTTP MCP server declaration Settings manages. */
export interface HttpMcpServerSettings {
  /** Stable tool namespace, `[A-Za-z0-9_-]{1,32}`. */
  readonly name: string
  /** Whether this server is mounted; a disabled entry stays configured but disconnected. */
  readonly enabled: boolean
  /** Transport discriminator; HTTP servers connect to one Streamable HTTP endpoint. */
  readonly transport: 'streamable-http'
  /** MCP endpoint URL. */
  readonly url: string
  /** Additional headers attached to every MCP request. */
  readonly headers: Readonly<Record<string, string>>
  /** Per-tool-call timeout in milliseconds; omission keeps the MCP client default. */
  readonly toolCallTimeoutMs?: number
}

/** One Settings-managed MCP server declaration. */
export type McpServerSettings = StdioMcpServerSettings | HttpMcpServerSettings

/** Live connection state derived from the server's registered tools. */
export type McpServerState = 'connected' | 'disconnected' | 'disabled' | 'failed'

/** One model-facing tool the server currently exposes. */
export interface McpToolStatus {
  /** Public ToolRuntime name (`mcp__<serverName>__<rawName>`). */
  readonly name: string
  /** Upstream model-facing description. */
  readonly description: string
}

/** One server's Settings view: its declaration, live state, and registered tools. */
export interface McpServerStatus {
  readonly name: string
  readonly enabled: boolean
  readonly transport: McpServerTransport
  /** stdio executable; absent for an HTTP server. */
  readonly command?: string
  /** stdio arguments; empty for an HTTP server. */
  readonly args: readonly string[]
  /** stdio environment entries; empty for an HTTP server. */
  readonly env: Readonly<Record<string, string>>
  /** stdio working directory; absent for an HTTP server. */
  readonly cwd?: string
  /** HTTP endpoint; absent for a stdio server. */
  readonly url?: string
  /** HTTP request headers; empty for a stdio server. */
  readonly headers: Readonly<Record<string, string>>
  /** Per-tool-call timeout in milliseconds; absent when the client default applies. */
  readonly toolCallTimeoutMs?: number
  /** `connected` once at least one tool is registered; `failed` when mounting was refused. */
  readonly state: McpServerState
  /** Model-facing tools the live connection currently registered. */
  readonly tools: readonly McpToolStatus[]
  /** Refusal detail when `state` is `failed`. */
  readonly error?: string
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * The configured server list changed or a server's registered tool set changed.
     * @mode emit
     */
    'mcp/changed'(): void
  }
}
