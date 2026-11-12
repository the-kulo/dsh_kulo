import { resolve } from 'node:path'
import { Service } from '@deepseek-ai/cordis'
import type { Context } from '@deepseek-ai/cordis'
import { FsError } from '@deepseek-ai/dsh-fs'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import { expandHomePath } from '@deepseek-ai/dsh-home-paths'
import type { Session } from '@deepseek-ai/dsh-session'
import type { DomainGlobal } from '@deepseek-ai/dsh-storage-domain'
// Type-only: the `ctx.sessionProjections` merge plus the `zone` projection key.
import type {} from '@deepseek-ai/dsh-session-projection'
import z from '@deepseek-ai/schemastery'
import { fsZonesDomainSpec } from './spec.ts'
import type { FsZonesDomainState } from './spec.ts'

export { FsError } from '@deepseek-ai/dsh-fs'

declare module '@deepseek-ai/cordis' {
  interface Context {
    fsZones: FsZonesService
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Dedicated sidebar zone the Session belongs to; null for ordinary Sessions. */
    zone: 'quick-qa' | 'secure' | null
  }
}

export interface Config {
  /** Directory holding the secure zone. */
  secureDir?: string
  /** Additional directories a secure-zone Session may access beside its zone directory. */
  additionalSecureDirs?: string[]
}

/** The Session and AbortSignal carried by one tool execution. */
export interface ZoneCarrier {
  readonly agent?: { readonly session: Session }
  readonly signal?: AbortSignal
}

/** Builds fs.resolve options, omitting undefined fields for exactOptionalPropertyTypes. */
function resolveOptions(
  cwd: string | undefined,
  signal: AbortSignal | undefined,
): { cwd?: string; signal?: AbortSignal } {
  const options: { cwd?: string; signal?: AbortSignal } = {}
  if (cwd !== undefined) options.cwd = cwd
  if (signal !== undefined) options.signal = signal
  return options
}

/**
 * Enforces the two-way directory isolation between the secure zone and the
 * workspace.
 *
 * A Session pinned to the secure zone may only touch the zone directory, and an
 * ordinary Session may not touch it at all. The rules apply to every sandbox
 * mode, so ordinary Sessions keep full access to the rest of the workspace.
 */
export default class FsZonesService extends Service {
  static Config: z<Config> = z.object({
    secureDir: z.string().default('~/.dsh/zones/secure'),
    additionalSecureDirs: z.array(z.string()).default([]),
  })

  static inject = ['storageDomain']

  /** Absolute path of the secure zone directory. */
  readonly secureRoot: string

  /** Additions the deployment configured, resolved and de-duplicated. */
  private readonly configuredRoots: string[]

  /** Absolute paths a secure-zone Session may touch: the zone directory and its additions. */
  private roots: string[]

  /** Durable added-roots handle of the open domain. */
  private global?: DomainGlobal<FsZonesDomainState>

  /** Absolute paths a secure-zone Session may touch: the zone directory and its additions. */
  secureRoots: readonly string[]

  constructor(ctx: Context, config: Config) {
    super(ctx, 'fsZones')
    this.secureRoot = resolve(expandHomePath(config.secureDir ?? '~/.dsh/zones/secure'))
    this.configuredRoots = [...new Set(
      (config.additionalSecureDirs ?? []).map((dir) => resolve(expandHomePath(dir))),
    )]
    this.roots = [this.secureRoot, ...this.configuredRoots]
    this.secureRoots = [...this.roots]
  }

  /**
   * Open the durable domain and restore the persisted additions over the
   * configured ones. The persisted set is authoritative once written, so a
   * deployment's configured additions only seed a first run.
   */
  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(fsZonesDomainSpec)
    this.ctx.effect(() => () => domain.close(), 'fsZones.domainClose')
    this.global = domain.global
    const state = domain.global.get()
    this.roots = state.initialized
      ? [this.secureRoot, ...state.additionalSecureDirs.map((dir) => resolve(expandHomePath(dir)))]
      : [this.secureRoot, ...this.configuredRoots]
    this.secureRoots = [...this.roots]
    if (!state.initialized) await this.persist()
  }

  /** The current additions, resolved and de-duplicated, minus the zone directory. */
  private addedRoots(): string[] {
    return [...new Set(this.roots.filter(root => root !== this.secureRoot))]
  }

  /** Durably record the current additions; a lost write self-heals on the next change. */
  private async persist(): Promise<void> {
    const global = this.global
    if (global === undefined) return
    await global.set({ initialized: true, additionalSecureDirs: this.addedRoots() })
  }

  /**
   * Add a directory a secure-zone Session may additionally touch. Idempotent:
   * re-adding an existing root keeps one entry.
   * @param dir - absolute or tilde-prefixed directory to allow beside the zone directory.
   */
  addSecureDir(dir: string): void {
    const resolved = resolve(expandHomePath(dir))
    if (!this.roots.includes(resolved)) this.roots.push(resolved)
    this.secureRoots = [...this.roots]
    this.schedulePersist()
  }

  /**
   * Withdraw one directory previously added through {@link addSecureDir}. The
   * zone directory itself is the zone's permanent root and is never withdrawn.
   * @param dir - absolute or tilde-prefixed directory to remove.
   */
  removeSecureDir(dir: string): void {
    const resolved = resolve(expandHomePath(dir))
    if (resolved === this.secureRoot) return
    this.roots = this.roots.filter(root => root !== resolved)
    this.secureRoots = [...this.roots]
    this.schedulePersist()
  }

  /**
   * Move one additional secure-zone root beside another, in registration order.
   * The zone directory itself is the zone's permanent first root and never moves.
   * @param dir - directory to move.
   * @param beforeDir - directory to insert before; omitted appends after the last addition.
   */
  reorderSecureDir(dir: string, beforeDir?: string): void {
    const resolved = resolve(expandHomePath(dir))
    const index = this.roots.indexOf(resolved)
    if (index <= 0) return
    const anchor = beforeDir === undefined ? undefined : resolve(expandHomePath(beforeDir))
    this.roots.splice(index, 1)
    const anchorIndex = anchor === undefined ? -1 : this.roots.indexOf(anchor)
    // A missing anchor, or the zone directory, appends instead of landing ahead of it.
    this.roots.splice(anchorIndex <= 0 ? this.roots.length : anchorIndex, 0, resolved)
    this.secureRoots = [...this.roots]
    this.schedulePersist()
  }

  /** Queue one durable write of the current additions, logging a lost write. */
  private schedulePersist(): void {
    void this.persist().catch((error: unknown) => {
      this.ctx.logger.warn(`fs-zones: persisting secure directories failed: ${String(error)}`)
    })
  }

  /**
   * Whether this execution belongs to a Session pinned to the secure zone: the
   * zone record, or a working directory inside one of the zone's roots. The
   * cwd rule keeps a Session created in a secure folder fenced even when its
   * creation predates the `session/zone` record.
   * @param exec Session carrier of the tool execution.
   * @returns `true` for secure-zone Sessions.
   */
  async isSecureSession(exec: ZoneCarrier): Promise<boolean> {
    if (exec.agent === undefined) return false
    const projections = this.ctx.get('sessionProjections')
    if (projections !== undefined
      && projections.snapshot(exec.agent.session, ['zone']).values.zone === 'secure') return true
    return this.isSecureCwd(exec.agent.session.header.cwd, exec.signal)
  }

  /** Whether `cwd` resolves inside one of the zone's roots. */
  private async isSecureCwd(cwd: string | undefined, signal: AbortSignal | undefined): Promise<boolean> {
    if (cwd === undefined) return false
    const fs = this.ctx.get('fs')
    if (fs === undefined) return false
    const options = resolveOptions(undefined, signal)
    const target = await fs.resolve(cwd, options)
    for (const root of this.secureRoots) {
      if (fs.contains(await fs.resolve(root, options), target)) return true
    }
    return false
  }

  /**
   * Whether `target` lies inside any secure-zone root (the zone directory or
   * one of its additions).
   */
  private async containsSecureRoot(exec: ZoneCarrier, target: FsTarget): Promise<boolean> {
    const fs = this.ctx.get('fs')
    if (fs === undefined) return false
    const options = resolveOptions(undefined, exec.signal)
    for (const rootPath of this.secureRoots) {
      const root = await fs.resolve(rootPath, options)
      if (fs.contains(root, target)) return true
    }
    return false
  }

  /**
   * Reject cross-zone access for one resolved target: secure-zone Sessions may
   * only touch their own zone (and its additions) and ordinary Sessions may
   * not touch the zone at all.
   * @param exec Session carrier of the tool execution.
   * @param target Resolved filesystem target about to be accessed.
   */
  async assertTarget(exec: ZoneCarrier, target: FsTarget): Promise<void> {
    const fs = this.ctx.get('fs')
    if (fs === undefined) return
    const inside = await this.containsSecureRoot(exec, target)
    if (inside === await this.isSecureSession(exec)) return
    throw new FsError(
      `cannot access "${target.displayPath}": ${inside ? 'secure-zone sessions are isolated from the workspace' : 'the secure zone is isolated from the workspace'}`,
      'FS_ZONE_DENIED',
    )
  }

  /**
   * Like {@link assertTarget}, resolving a raw path (relative against `cwd`) first.
   * @param exec Session carrier of the tool execution.
   * @param path Path about to be accessed.
   * @param cwd Directory relative paths resolve against.
   */
  async assertPath(exec: ZoneCarrier, path: string, cwd?: string): Promise<void> {
    const fs = this.ctx.get('fs')
    if (fs === undefined) return
    const target = await fs.resolve(path, resolveOptions(cwd, exec.signal))
    const inside = await this.containsSecureRoot(exec, target)
    if (inside === await this.isSecureSession(exec)) return
    throw new FsError(
      `cannot access "${path}": ${inside ? 'secure-zone sessions are isolated from the workspace' : 'the secure zone is isolated from the workspace'}`,
      'FS_ZONE_DENIED',
    )
  }
}
