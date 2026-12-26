/**
 * Session Chain service (`ctx.sessionChains`): one manager Session drives a
 * sequence or DAG of child tasks, each in its own child Session.
 *
 * The service appends durable `chain/*` events to the manager Session log,
 * folds them into the `sessionChain` projection, and drives each chain from
 * child settlement instead of polling. A successful task advances its
 * dependents automatically; a terminal failure blocks the chain and wakes the
 * manager once.
 *
 * @module @deepseek-ai/dsh-session-chain
 */

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { Session } from '@deepseek-ai/dsh-session'
import { SessionChainError } from './error.ts'
import { ChainJournal } from './journal.ts'
import { ChainRuntime } from './runtime.ts'
import { chainProjectionDefinition, chainView } from './projection.ts'
import { createChain, decisionChainFor, latestChainFor, nextChainId } from './state.ts'
import type { ChainProjectionState } from './state.ts'
import { DEFAULT_CHAIN_CONFIG, type ResolvedChainConfig } from './config.ts'
import type {
  ChainAbortRequest,
  ChainDecisionRequest,
  ChainId,
  ChainStatusRequest,
  ChainView,
  Config,
  CreateChainRequest,
} from './types.ts'

export type * from './types.ts'
export { SessionChainError, type SessionChainErrorCode } from './error.ts'
export { ChainId, ChainTaskId } from './types.ts'
export {
  chainSettled,
  createChain,
  recomputeStatus,
  readyTasks,
  type ChainProjectionState,
  type CreateChainInput,
} from './state.ts'
export { chainProjectionDefinition, chainProjectionView, chainView } from './projection.ts'
export { ChainRuntime } from './runtime.ts'
export { ChainJournal } from './journal.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    sessionChains: SessionChainService
  }
}

/**
 * Owns one manager Session's chains, their durable events, and their live
 * runtimes.
 */
export class SessionChainService extends Service {
  static inject = ['agents', 'sessions', 'subagents', 'sessionProjections']

  static Config: z<Config> = z.object({
    provider: z.string().min(1).default(DEFAULT_CHAIN_CONFIG.provider),
    maxRetries: z.number().step(1).min(0).max(100).default(DEFAULT_CHAIN_CONFIG.maxRetries),
    maxTasks: z.number().step(1).min(1).max(512).default(DEFAULT_CHAIN_CONFIG.maxTasks),
    maxChains: z.number().step(1).min(1).max(128).default(DEFAULT_CHAIN_CONFIG.maxChains),
    handoffChars: z.number().step(1).min(1).max(100000).default(DEFAULT_CHAIN_CONFIG.handoffChars),
    summaryChars: z.number().step(1).min(1).max(20000).default(DEFAULT_CHAIN_CONFIG.summaryChars),
  })

  private projection!: ProjectionHandle<ChainProjectionState>
  private journal!: ChainJournal
  private readonly resolved: ResolvedChainConfig
  private readonly runtimes = new Map<ChainId, ChainRuntime>()

  /**
   * @param ctx - service context.
   * @param config - resolved deployment values.
   */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'sessionChains')
    this.resolved = {
      provider: config.provider ?? DEFAULT_CHAIN_CONFIG.provider,
      maxRetries: config.maxRetries ?? DEFAULT_CHAIN_CONFIG.maxRetries,
      maxTasks: config.maxTasks ?? DEFAULT_CHAIN_CONFIG.maxTasks,
      maxChains: config.maxChains ?? DEFAULT_CHAIN_CONFIG.maxChains,
      handoffChars: config.handoffChars ?? DEFAULT_CHAIN_CONFIG.handoffChars,
      summaryChars: config.summaryChars ?? DEFAULT_CHAIN_CONFIG.summaryChars,
    }
  }

  protected async [Service.init](): Promise<void> {
    this.projection = await this.ctx.sessionProjections.register(chainProjectionDefinition(this.resolved.maxChains))
    this.journal = new ChainJournal(this.ctx)
    this.ctx.effect(() => () => {
      for (const runtime of this.runtimes.values()) void runtime.dispose()
      this.runtimes.clear()
    }, 'session-chain.runtimes')
    this.ctx.on('agent/created', ({ agent, source }) => {
      if (source !== 'startup' && source !== 'resume') return
      if (agent.session.header.origin === 'subagent') return
      void this.recoverManager(agent)
    })
    this.ctx.on('agent/disposed', ({ agent }) => {
      for (const [chainId, runtime] of [...this.runtimes]) {
        if (runtime.managerSessionId !== agent.session.id) continue
        this.runtimes.delete(chainId)
        void runtime.dispose()
      }
    })
  }

  /**
   * Create one chain in the caller's root Session and start its ready tasks.
   * @param agent - exact live root Session Agent.
   * @param request - objective, tasks, and optional retry override.
   * @param signal - cancellation before the creation event is appended.
   * @returns the new chain view.
   * @throws {SessionChainError} when the caller is not a root, another chain is active, or the request is invalid.
   */
  async create(agent: Agent, request: CreateChainRequest, signal?: AbortSignal): Promise<ChainView> {
    const root = this.rootOf(agent)
    signal?.throwIfAborted()
    const chainId = await this.journal.transact(root.session.id, async () => {
      const projection = this.readProjection(root.session)
      const active = projection.chains.find(chain =>
        chain.managerSessionId === root.session.id && (chain.status === 'active' || chain.status === 'blocked'),
      )
      if (active !== undefined) {
        throw new SessionChainError(
          `chain "${active.chainId}" is still ${active.status}; stop it before creating another`,
          'CHAIN_ALREADY_ACTIVE',
        )
      }
      const id = nextChainId(projection.nextChainNumber)
      const maxRetries = request.maxRetries ?? this.resolved.maxRetries
      const state = createChain({
        chainId: id,
        managerSessionId: root.session.id,
        title: request.title,
        maxRetries,
        tasks: request.tasks,
        maxTasks: this.resolved.maxTasks,
        now: Date.now(),
      })
      await this.journal.appendAndFlush(root, [[
        'chain/created',
        {
          version: 1,
          chainId: id,
          managerSessionId: root.session.id,
          title: state.title,
          maxRetries,
          tasks: state.tasks,
          createdAt: state.createdAt,
        },
      ]])
      return id
    })
    const runtime = new ChainRuntime(this.ctx, this.journal, this.projection, root, chainId, this.resolved)
    this.runtimes.set(chainId, runtime)
    await runtime.start()
    return this.requireView(root.session, chainId)
  }

  /**
   * Read one chain.
   * @param agent - exact live root Session Agent.
   * @param request - optional chain identity; omission selects the newest chain.
   * @returns the chain view.
   * @throws {SessionChainError} when no chain matches.
   */
  status(agent: Agent, request: ChainStatusRequest = {}): ChainView {
    const root = this.rootOf(agent)
    return this.requireView(root.session, this.selectChainId(root.session, request.chainId, 'latest'))
  }

  /**
   * Apply one manager decision to a chain.
   * @param agent - exact live root Session Agent.
   * @param request - decision, optional task, and note.
   * @param signal - cancellation before the decision is appended.
   * @returns the chain view after the decision.
   * @throws {SessionChainError} when the decision does not fit the chain state.
   */
  async decide(agent: Agent, request: ChainDecisionRequest, signal?: AbortSignal): Promise<ChainView> {
    const root = this.rootOf(agent)
    signal?.throwIfAborted()
    const chainId = this.selectChainId(root.session, request.chainId, 'decision')
    const runtime = await this.runtimeFor(root, chainId)
    const state = await this.journal.transact(root.session.id, () => runtime.decide(request))
    return chainView(state)
  }

  /**
   * Abort one chain and stop its live children.
   * @param agent - exact live root Session Agent.
   * @param request - optional chain identity and reason.
   * @returns the aborted chain view.
   * @throws {SessionChainError} when no chain matches.
   */
  async abort(agent: Agent, request: ChainAbortRequest = {}): Promise<ChainView> {
    const root = this.rootOf(agent)
    const chainId = this.selectChainId(root.session, request.chainId, 'decision')
    const runtime = await this.runtimeFor(root, chainId)
    const state = await this.journal.transact(root.session.id, () =>
      runtime.abort(request.reason ?? 'aborted by the manager'),
    )
    return chainView(state)
  }

  /** Require the caller to be the root of its own subagent tree. */
  private rootOf(agent: Agent): Agent {
    const root = this.ctx.subagents.rootOf(agent)
    if (root !== agent) {
      throw new SessionChainError('run a chain from its root Session', 'CHAIN_INVALID_REQUEST')
    }
    return root
  }

  /** Read the projection or fail with its corruption reason. */
  private readProjection(session: Session): ChainProjectionState {
    const projection = this.projection.stateOf(session)
    if (projection.failure !== undefined) {
      throw new SessionChainError(projection.failure, 'CHAIN_STATE_CORRUPT')
    }
    return projection
  }

  /** Select one chain identity by explicit id or by role. */
  private selectChainId(session: Session, chainId: string | undefined, mode: 'latest' | 'decision'): ChainId {
    const projection = this.readProjection(session)
    let chain = chainId === undefined ? undefined : projection.chains.find(candidate => candidate.chainId === chainId)
    if (chainId === undefined) {
      chain = mode === 'decision'
        ? decisionChainFor(projection, session.id)
        : latestChainFor(projection, session.id)
    }
    if (chain === undefined) {
      throw new SessionChainError('no chain matches this request', 'CHAIN_NOT_FOUND')
    }
    return chain.chainId
  }

  /** Read one chain view or fail. */
  private requireView(session: Session, chainId: ChainId): ChainView {
    const projection = this.readProjection(session)
    const chain = projection.chains.find(candidate => candidate.chainId === chainId)
    if (chain === undefined) {
      throw new SessionChainError(`chain "${chainId}" is not in the projection`, 'CHAIN_NOT_FOUND')
    }
    return chainView(chain)
  }

  /** Return the live runtime for one chain, recovering it after a restart. */
  private async runtimeFor(agent: Agent, chainId: ChainId): Promise<ChainRuntime> {
    const existing = this.runtimes.get(chainId)
    if (existing !== undefined) return existing
    const runtime = new ChainRuntime(this.ctx, this.journal, this.projection, agent, chainId, this.resolved)
    this.runtimes.set(chainId, runtime)
    try {
      await runtime.recover({ notifyBlocked: false })
    } catch (error: unknown) {
      this.runtimes.delete(chainId)
      throw error
    }
    return runtime
  }

  /** Recover every active chain owned by one resumed manager Session. */
  private async recoverManager(agent: Agent): Promise<void> {
    let projection: ChainProjectionState
    try {
      projection = this.readProjection(agent.session)
    } catch (error: unknown) {
      this.ctx.logger.warn(`session-chain: chain projection unreadable for ${agent.session.id}: ${String(error)}`)
      return
    }
    for (const chain of projection.chains) {
      if (chain.managerSessionId !== agent.session.id) continue
      if (chain.status !== 'active') continue
      if (this.runtimes.has(chain.chainId)) continue
      const runtime = new ChainRuntime(this.ctx, this.journal, this.projection, agent, chain.chainId, this.resolved)
      this.runtimes.set(chain.chainId, runtime)
      try {
        await runtime.recover()
      } catch (error: unknown) {
        this.runtimes.delete(chain.chainId)
        this.ctx.logger.warn(`session-chain: chain ${chain.chainId} recovery failed: ${String(error)}`)
      }
    }
  }
}

export default SessionChainService
