/**
 * Settings-managed MCP server connections.
 *
 * This package owns the Host half of the MCP settings seam: it reads the
 * server list Settings writes into its own volatile `servers` field, mounts one
 * `@deepseek-ai/dsh-mcp-client` instance per enabled entry at the global scope,
 * and publishes the live catalog (declaration, connection state, registered
 * tools) through the `mcp` Remote namespace. The client bridge stays the single
 * owner of transports, tool naming, and reconnection; this service only decides
 * which declarations are live.
 *
 * @module @deepseek-ai/dsh-mcp-settings
 */

import type { Context, Fiber, Volatile } from '@deepseek-ai/cordis'
// Type-only: the Loader's Fiber.entry and `loader/volatile-update` augmentations.
import type {} from '@deepseek-ai/cordis-plugin-loader'
import z from '@deepseek-ai/schemastery'
import * as McpClient from '@deepseek-ai/dsh-mcp-client'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { McpServerSettings, McpServerStatus, McpToolStatus } from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Settings-managed MCP server connections and their live catalog. */
    mcpSettings: McpSettings
  }
}

/** Valid `serverName`, kept below the public tool-name budget. */
const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/** Streamable HTTP endpoints are absolute HTTP(S) URLs. */
const HTTP_URL_PATTERN = /^https?:\/\/\S+$/u

const ServerName = z.string().required().pattern(SERVER_NAME_PATTERN)

const StdioServer = z.object({
  name: ServerName,
  enabled: z.boolean().default(true),
  transport: z.const('stdio'),
  command: z.string().required(),
  args: z.array(String).default([]),
  env: z.dict(String).default({}),
  cwd: z.string().default(''),
  toolCallTimeoutMs: z.number().step(1).min(1),
})

const HttpServer = z.object({
  name: ServerName,
  enabled: z.boolean().default(true),
  transport: z.const('streamable-http'),
  url: z.string().required().pattern(HTTP_URL_PATTERN),
  headers: z.dict(String).default({}),
  toolCallTimeoutMs: z.number().step(1).min(1),
})

const Server = z.union([StdioServer, HttpServer]) as z<McpServerSettings>

/** Settings-owned MCP server list schema; calling it validates and normalizes input. */
export const ServerConfig = Server

/** Mcp settings configuration. */
export interface Config {
  /** MCP servers Settings manages; written without remounting this service. */
  servers: Volatile<McpServerSettings[]>
}

/** One mounted client instance and the declaration that produced it. */
interface MountedServer {
  readonly settings: McpServerSettings
  readonly fiber: Fiber | undefined
  readonly error: string | undefined
}

/** Render an arbitrary failure without letting coercion escape containment. */
function messageOf(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error)
  } catch {
    return '[unrenderable thrown value]'
  }
}

/** Canonical identity of one declaration, so an unchanged entry keeps its live connection. */
function signatureOf(server: McpServerSettings): string {
  return JSON.stringify(server)
}

/** Translate one Settings declaration into the client bridge's resolved config. */
function toClientConfig(server: McpServerSettings): McpClient.Config {
  // Omission keeps the MCP client's own default, so an older declaration stays valid.
  const timeout = server.toolCallTimeoutMs === undefined ? {} : { toolCallTimeoutMs: server.toolCallTimeoutMs }
  if (server.transport === 'stdio') {
    return McpClient.Config({
      transport: 'stdio',
      serverName: server.name,
      command: server.command,
      args: [...server.args],
      env: { ...server.env },
      cwd: server.cwd,
      ...timeout,
      failOnStartupError: false,
    })
  }
  return McpClient.Config({
    transport: 'streamable-http',
    serverName: server.name,
    url: server.url,
    headers: { ...server.headers },
    ...timeout,
    failOnStartupError: false,
  })
}

/** The Settings-owned MCP connection registry and Remote catalog. */
export default class McpSettings extends TypertRemoteService {
  static inject = ['tools']

  static Config = z.object({
    servers: z.array(Server).default([]).volatile(),
  })

  private readonly entryId: string | undefined
  private readonly mounted = new Map<string, MountedServer>()
  private closed = false

  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'mcpSettings', { namespace: 'mcp' })
    this.entryId = ctx.fiber.entry?.options.id
    ctx.effect(() => {
      const stopVolatile = ctx.on('loader/volatile-update', () => { void this.reconcile() })
      const stopTools = ctx.on('tools/change', () => { this.changed() })
      return async () => {
        this.closed = true
        stopVolatile()
        stopTools()
        await this.disposeMounted()
      }
    }, 'mcp-settings')
    void this.reconcile()
  }

  /**
   * Read the live catalog: every configured declaration with its connection
   * state and the tools its mounted client currently registered.
   * @returns one status per configured server, in Settings order.
   */
  @Remote
  servers(): McpServerStatus[] {
    const definitions = this.ctx.tools.definitions()
    return this.config.servers.get().map((server) => this.statusOf(server, definitions))
  }

  /**
   * Replace the configured server list through Settings, without remounting this
   * service. `mcp/changed` announces the committed list; the reconciler mounts
   * and unmounts the client instances that changed.
   * @param servers - complete server list in display order.
   * @throws {RemoteError} `mcp/invalid-server`, `mcp/duplicate-name`, or
   *   `mcp/settings-unavailable`.
   */
  @Remote
  async setServers(servers: readonly McpServerSettings[]): Promise<void> {
    const normalized = servers.map((server, index) => {
      try {
        return ServerConfig(server)
      } catch (error) {
        throw new RemoteError(
          'mcp/invalid-server',
          `Server ${String(index + 1)} is invalid: ${messageOf(error)}`,
          { field: 'servers', reason: 'invalid' },
        )
      }
    })
    const seen = new Set<string>()
    for (const server of normalized) {
      if (seen.has(server.name)) {
        throw new RemoteError('mcp/duplicate-name', `Server name "${server.name}" is listed twice`, { name: server.name })
      }
      seen.add(server.name)
    }
    const settings = this.ctx.get('settings')
    if (settings === undefined || this.entryId === undefined) {
      throw new RemoteError('mcp/settings-unavailable', 'MCP servers require the settings service and a profile entry', {})
    }
    await settings.update(this.entryId, { servers: normalized })
  }

  /** Project one declaration and its live tools into the Remote status record. */
  private statusOf(
    server: McpServerSettings,
    definitions: readonly ToolDefinition[],
  ): McpServerStatus {
    const mounted = this.mounted.get(server.name)
    const prefix = `mcp__${server.name}__`
    const tools: McpToolStatus[] = definitions
      .filter(definition => definition.name.startsWith(prefix))
      .map(definition => ({ name: definition.name, description: definition.description }))
    const state = !server.enabled
      ? 'disabled'
      : mounted?.error !== undefined
        ? 'failed'
        : tools.length > 0 ? 'connected' : 'disconnected'
    const stdio = server.transport === 'stdio'
    return {
      name: server.name,
      enabled: server.enabled,
      transport: server.transport,
      ...stdio
        ? { command: server.command, cwd: server.cwd }
        : { url: server.url },
      args: stdio ? [...server.args] : [],
      env: stdio ? { ...server.env } : {},
      headers: stdio ? {} : { ...server.headers },
      ...server.toolCallTimeoutMs === undefined ? {} : { toolCallTimeoutMs: server.toolCallTimeoutMs },
      state,
      tools,
      ...mounted?.error !== undefined ? { error: mounted.error } : {},
    }
  }

  /**
   * Reconcile the mounted client instances with the configured list: drop
   * removed, disabled, and changed entries; mount new ones. An unchanged entry
   * keeps its live connection across a Settings write.
   */
  private async reconcile(): Promise<void> {
    if (this.closed) return
    const desired = this.config.servers.get()
    const next = new Map(desired.map(server => [server.name, server]))
    for (const [name, mounted] of [...this.mounted.entries()]) {
      const candidate = next.get(name)
      if (candidate === undefined || !candidate.enabled || signatureOf(mounted.settings) !== signatureOf(candidate)) {
        await this.unmount(name)
      }
    }
    for (const server of desired) {
      if (!server.enabled || this.mounted.has(server.name)) continue
      await this.mount(server)
    }
    this.changed()
  }

  /** Mount one enabled declaration as a global mcp-client instance. */
  private async mount(server: McpServerSettings): Promise<void> {
    if (this.closed) return
    let config: McpClient.Config
    try {
      config = toClientConfig(server)
    } catch (error) {
      this.mounted.set(server.name, { settings: server, fiber: undefined, error: messageOf(error) })
      return
    }
    try {
      const fiber = await this.ctx.plugin(McpClient, config)
      this.mounted.set(server.name, { settings: server, fiber, error: undefined })
    } catch (error) {
      this.mounted.set(server.name, { settings: server, fiber: undefined, error: messageOf(error) })
    }
  }

  /** Dispose one mounted instance and forget it. */
  private async unmount(name: string): Promise<void> {
    const mounted = this.mounted.get(name)
    if (mounted === undefined) return
    this.mounted.delete(name)
    if (mounted.fiber !== undefined) await mounted.fiber.dispose()
  }

  /** Dispose every mounted instance, leaving the registry empty. */
  private async disposeMounted(): Promise<void> {
    for (const name of [...this.mounted.keys()]) await this.unmount(name)
  }

  /** Announce a catalog change while this service is still live. */
  private changed(): void {
    if (this.closed) return
    this.ctx.emit('mcp/changed')
  }
}
