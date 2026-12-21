/**
 * Settings-managed MCP servers.
 *
 * This package owns the Host half of the MCP settings seam: it reads the server
 * list Settings writes into its own volatile `servers` field and contributes
 * every enabled entry to `@deepseek-ai/dsh-mcp-manager`, which owns validation,
 * connection mounting, reconnection, status, and probing for the whole Host.
 * This service adds only what the settings page needs beyond the manager: the
 * Settings declaration grammar and its Settings-owned storage, canonical
 * identity reconciliation so an unchanged entry keeps its live connection, the
 * tool attribution and state projection the page lists, and the `mcp` Remote
 * namespace.
 *
 * @module @deepseek-ai/dsh-mcp-settings
 */

import type { Context, Volatile } from '@deepseek-ai/cordis'
// Type-only: the Loader's Fiber.entry and `loader/volatile-update` augmentations.
import type {} from '@deepseek-ai/cordis-plugin-loader'
import z from '@deepseek-ai/schemastery'
import type { McpManagedServerStatus, McpServerRegistration } from '@deepseek-ai/dsh-mcp-manager'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { McpServerSettings, McpServerState, McpServerStatus, McpToolStatus } from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Settings-managed MCP servers and their live catalog. */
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

/** One entry this service registered with the manager. */
interface Contribution {
  readonly settings: McpServerSettings
  /** Manager-owned registration remover. */
  readonly dispose: () => void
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

/** Translate one Settings declaration into the manager's registered-entry fields. */
function toRegistration(server: McpServerSettings): McpServerRegistration {
  // Omission keeps the MCP client's own default, so an older declaration stays valid.
  const timeout = server.toolCallTimeoutMs === undefined ? {} : { toolCallTimeoutMs: server.toolCallTimeoutMs }
  return server.transport === 'stdio'
    ? {
      transport: 'stdio',
      command: server.command,
      args: [...server.args],
      env: { ...server.env },
      cwd: server.cwd,
      ...timeout,
    }
    : {
      transport: 'streamable-http',
      url: server.url,
      headers: { ...server.headers },
      ...timeout,
    }
}

/**
 * The diagnostic a live manager status carries, when it has one: a refused
 * activation, an unconfirmed cleanup, or the reason a connection is waiting or
 * retrying.
 * @param status - the manager's status for one server, when it reports one.
 * @returns the failure text, or undefined for a healthy or not-yet-attempted server.
 */
function diagnosticOf(status: McpManagedServerStatus | undefined): string | undefined {
  if (status === undefined) return undefined
  switch (status.state) {
    case 'failed': return status.reason === 'load' ? status.lastError : 'The previous connection did not confirm closure'
    case 'reconnecting':
    case 'waiting-credentials':
    case 'waiting-authorization': return status.lastError
    case 'closed':
    case 'connecting':
    case 'connected':
    case 'disabled': return undefined
  }
}

/** The Settings-owned MCP server catalog and its Remote methods. */
export default class McpSettings extends TypertRemoteService {
  static inject = ['tools', 'mcpManager']

  static Config = z.object({
    servers: z.array(Server).default([]).volatile(),
  })

  private readonly entryId: string | undefined
  /** Entries registered with the manager, keyed by the Settings `name`. */
  private readonly contributions = new Map<string, Contribution>()
  /** Manager refusals the status projection reports as `failed`. */
  private readonly refusals = new Map<string, string>()
  private closed = false

  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'mcpSettings', { namespace: 'mcp' })
    this.entryId = ctx.fiber.entry?.options.id
    ctx.effect(() => {
      const stopVolatile = ctx.on('loader/volatile-update', () => { this.reconcile() })
      // A registration the manager refused is retried whenever the tool set moves,
      // because a name held by another plugin's server is usually released there.
      const stopTools = ctx.on('tools/change', () => { this.reconcile() })
      const stopStatus = ctx.on('mcp-manager/status', () => { this.changed() })
      return () => {
        this.closed = true
        stopVolatile()
        stopTools()
        stopStatus()
        for (const name of [...this.contributions.keys()]) this.withdraw(name)
      }
    }, 'mcp-settings')
    this.reconcile()
  }

  /**
   * Read the live catalog: every configured declaration with its connection
   * state and the tools its registered server currently exposes.
   * @returns one status per configured server, in Settings order.
   */
  @Remote
  servers(): McpServerStatus[] {
    const definitions = this.ctx.tools.getAll()
    const live = this.ctx.mcpManager.list()
    return this.config.servers.get().map(server =>
      this.statusOf(server, definitions, live.find(view => view.name === server.name)?.status))
  }

  /**
   * Replace the configured server list through Settings, without remounting this
   * service. `mcp/changed` announces the committed list; the reconciler
   * registers and withdraws the manager entries that changed.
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

  /** Project one declaration, its live manager status, and its live tools into the Remote status record. */
  private statusOf(
    server: McpServerSettings,
    definitions: readonly ToolDefinition[],
    status: McpManagedServerStatus | undefined,
  ): McpServerStatus {
    const refusal = this.refusals.get(server.name)
    const prefix = `mcp__${server.name}__`
    const tools: McpToolStatus[] = definitions
      .filter(definition => definition.name.startsWith(prefix))
      .map(definition => ({ name: definition.name, description: definition.description }))
    const state: McpServerState = !server.enabled
      ? 'disabled'
      : refusal !== undefined || status?.state === 'failed'
        ? 'failed'
        : status?.state === 'connected' ? 'connected' : 'disconnected'
    const error = refusal ?? diagnosticOf(status)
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
      ...error === undefined ? {} : { error },
    }
  }

  /**
   * Reconcile the manager registrations with the configured list: withdraw
   * removed, disabled, and changed entries; register new ones. An unchanged
   * entry keeps its live connection across a Settings write.
   */
  private reconcile(): void {
    if (this.closed) return
    const desired = this.config.servers.get()
    const wanted = new Map(desired.filter(server => server.enabled).map(server => [server.name, server]))
    for (const [name, contribution] of [...this.contributions]) {
      const candidate = wanted.get(name)
      if (candidate === undefined || signatureOf(contribution.settings) !== signatureOf(candidate)) this.withdraw(name)
    }
    for (const server of desired) {
      if (!server.enabled || this.contributions.has(server.name)) continue
      this.contribute(server)
    }
    for (const name of [...this.refusals.keys()]) {
      if (!wanted.has(name)) this.refusals.delete(name)
    }
    this.changed()
  }

  /** Contribute one enabled declaration to the manager, recording its refusal. */
  private contribute(server: McpServerSettings): void {
    if (this.closed) return
    try {
      const dispose = this.ctx.mcpManager.register(server.name, toRegistration(server))
      this.contributions.set(server.name, { settings: server, dispose })
      this.refusals.delete(server.name)
    } catch (error) {
      this.refusals.set(server.name, messageOf(error))
    }
  }

  /** Remove one manager registration and forget it. */
  private withdraw(name: string): void {
    const contribution = this.contributions.get(name)
    if (contribution === undefined) return
    this.contributions.delete(name)
    contribution.dispose()
  }

  /** Announce a catalog change while this service is still live. */
  private changed(): void {
    if (this.closed) return
    this.ctx.emit('mcp/changed')
  }
}
