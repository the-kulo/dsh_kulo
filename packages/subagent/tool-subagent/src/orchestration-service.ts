/** Host-owned cross-pool fan-out planner for subagent dispatch. */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Session } from '@deepseek-ai/dsh-session'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { ModelSelectionPolicy, ModelWorkNature } from './model-selection.ts'
import { modelPoolForRoute } from './model-selection.ts'
import {
  subagentModelSelectionPolicy,
  subagentModelSelectionProjectionDefinition,
} from './model-selection-state.ts'
import { selectModelsForNature } from './model-selection.ts'
import {
  decideOrchestration,
  planFanout,
  type OrchestrationDecision,
  type OrchestrationPlan,
  type OrchestrationTask,
} from './orchestration.ts'
import {
  deriveOrchestrationSignals,
  isTestPath,
  mentionedFiles,
  type WorkspaceSignalInput,
} from './orchestration-signals.ts'

export {
  decideOrchestration,
  planFanout,
  type OrchestrationDecision,
  type OrchestrationKind,
  type OrchestrationPlan,
  type OrchestrationSignals,
  type OrchestrationTask,
  type OrchestrationTaskKind,
} from './orchestration.ts'
export {
  classifyWorkKind,
  deriveOrchestrationSignals,
  type DerivedOrchestrationSignals,
  type WorkspaceSignalInput,
} from './orchestration-signals.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * One fan-out decision before child creation. Log-only: it records the
     * planned kind, routes, pools, and oversubscription so a resumed or
     * audited Session reconstructs why children were spread the way they were.
     * @param data - Plan identity and per-child assignments.
     */
    'orchestration/plan': {
      /** Record version. */
      readonly version: 1
      /** Planned child count classification. */
      readonly kind: OrchestrationPlan['kind']
      /** Split decision: single, fan-out, or discussion. */
      readonly decision: OrchestrationDecision['kind']
      /** Number of planned children. */
      readonly tasks: number
      /** Per-child work nature, exact route, pool, and oversubscription flag. */
      readonly assignments: readonly {
        readonly nature: ModelWorkNature
        readonly provider: string
        readonly model: string
        readonly pool: string
        readonly oversubscribed: boolean
      }[]
      /** Whether any assignment exceeded its pool's headroom. */
      readonly oversubscribed: boolean
    }
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Cross-pool fan-out planner. */
    subagentOrchestration: SubagentOrchestrationService
  }
}

/** Deployment ceiling on planned fan-out children. */
export interface Config {
  /** Maximum children one plan may start. */
  maxAgents: number
}

/**
 * Plans cross-pool fan-outs from the Session's model policy and the live pool
 * headroom, records the decision, and accounts reservations so a provider's
 * rate limit cannot serialize a batch.
 */
export class SubagentOrchestrationService extends Service {
  static inject = ['agents', 'subagentModelPools', 'sessionProjections', 'sessions']

  static Config = z.object({
    maxAgents: z.number().step(1).min(1).default(4),
  })

  private policyHandle!: ProjectionHandle<ModelSelectionPolicy | null>
  private readonly reservations = new Map<SessionId, string>()
  private readonly plannedSessions = new Set<SessionId>()

  /**
   * @param ctx - the service's own context.
   * @param config - resolved deployment ceiling.
   */
  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'subagentOrchestration')
  }

  protected async [Service.init](): Promise<void> {
    this.policyHandle = await this.ctx.sessionProjections.register(subagentModelSelectionProjectionDefinition)
    this.ctx.on('subagent/start', (info) => { this.trackStart(info.id) })
    this.ctx.on('subagent/end', (info) => { this.release(info.id) })
    this.ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next()
      const { agent, step, messages } = payload
      if (step !== 1 || this.plannedSessions.has(agent.session.id)) return decision
      const boundary = this.ctx.agents.turnBoundaryOf(agent.session)
      if (boundary.lastTurn > 0) return decision
      this.plannedSessions.add(agent.session.id)
      this.injectFirstTurnPlan(agent, messages)
      return decision
    })
  }

  /**
   * First-turn automatic decision: derive signals from the task text and the
   * paths it mentions, plan, and when the decision fans out, register a system
   * prompt context carrying the plan for this step's assembly. The plan is a
   * pure function of the logged `orchestration/plan`, so it stays reconstructable.
   * @param agent - Agent whose first step is about to assemble.
   * @param messages - Claimed messages for the step.
   */
  private injectFirstTurnPlan(
    agent: Agent,
    messages: readonly { readonly content: readonly ContentBlock[] }[],
  ): void {
    try {
      const text = messages.flatMap(message => message.content)
        .filter(block => block.type === 'text')
        .map(block => block.text)
        .join('\n')
        .trim()
      if (text === '') return
      const files = mentionedFiles(text)
      const plan = this.planTask(
        agent.session,
        { description: text.slice(0, 80), prompt: text },
        { files, verifiable: files.some(isTestPath) },
      )
      if (plan.kind === 'single') return
      const routes = plan.assignments
        .map(assignment => `${assignment.nature}:${assignment.route.provider}/${assignment.route.model}`)
        .join(', ')
      const systemPrompt = agent.ctx.get('systemPrompt')
      if (systemPrompt === undefined) return
      const summary = `Orchestration decision: fan out ${plan.assignments.length} children by work nature across pools (${routes}).`
      agent.ctx.effect(() => systemPrompt.context({
        name: 'orchestration:plan',
        order: systemPrompt.getContextOrder('ORCHESTRATION_PLAN'),
        text: summary,
      }))
    } catch {
      // No auto-select policy, or no candidate serves the nature: the first
      // turn proceeds without an injected plan.
    }
  }

  /**
   * Account one pool slot for a child at publication, keyed by its session id.
   * Deriving the pool from the child's own request header keeps the reservation
   * race-free: the start edge always precedes the end edge, so the pairing is
   * complete before either can settle.
   * @param childId - Child session id published by `subagent/start`.
   */
  private trackStart(childId: SessionId): void {
    const session = this.ctx.sessions.get(childId)
    if (session === undefined) return
    const config = session.requestHeader()?.config
    const provider = config?.provider
    const model = config?.model
    if (provider === undefined || model === undefined) return
    const policy = subagentModelSelectionPolicy(this.policyHandle, session)
    if (policy === undefined) return
    const pool = modelPoolForRoute(policy.modelCapabilities, { provider, model })
    this.reservations.set(childId, pool)
    this.ctx.subagentModelPools.acquire(pool)
  }

  /**
   * Plan a fan-out for one Session and record the decision.
   * @param session - Session whose authorized model policy applies.
   * @param tasks - Work units to delegate, in priority order.
   * @param natures - Work nature per task, aligned with `tasks`.
   * @param maxAgents - Optional per-call ceiling override.
   * @returns The planned kind and per-child assignments.
   * @throws When the Session has no auto-select model policy.
   */
  async plan(
    session: Session,
    tasks: readonly OrchestrationTask[],
    natures: readonly ModelWorkNature[],
    maxAgents?: number,
  ): Promise<OrchestrationPlan> {
    const policy = this.requirePolicy(session)
    const planned = planFanout(
      tasks,
      natures,
      policy.routes,
      policy.modelCapabilities,
      this.ctx.subagentModelPools.headroom(),
      maxAgents ?? this.config.maxAgents,
    )
    this.record(session, planned.kind, planned)
    return planned
  }

  /**
   * Decide and plan one task from its work nature and structural signals, then
   * record the decision. A single code module stays single-agent; independent
   * modules fan out across the pools that serve the nature; discussion is left
   * to the discussion room.
   * @param session - Session whose authorized model policy applies.
   * @param task - The task text.
   * @param input - Touched files and verifier presence.
   * @param maxAgents - Optional per-call ceiling override.
   * @returns The plan; `single` plans no children.
   * @throws When the Session has no auto-select policy or no model serves the nature.
   */
  planTask(
    session: Session,
    task: OrchestrationTask,
    input: WorkspaceSignalInput,
    maxAgents?: number,
  ): OrchestrationPlan {
    const policy = this.requirePolicy(session)
    const headroom = this.ctx.subagentModelPools.headroom()
    const signals = deriveOrchestrationSignals(task.description, task.prompt, input)
    const decision = decideOrchestration({
      ...signals,
      maxAgents: maxAgents ?? this.config.maxAgents,
      headroom,
    })
    const planned: OrchestrationPlan = decision.kind === 'fan-out'
      ? {
          kind: 'fan-out',
          assignments: selectModelsForNature(
            signals.kind,
            decision.agents,
            policy.routes,
            policy.modelCapabilities,
            headroom,
          ),
          oversubscribed: false,
        }
      : { kind: 'single', assignments: [], oversubscribed: false }
    this.record(session, decision.kind, planned)
    return planned
  }

  /**
   * Read the Session's auto-select model policy.
   * @param session - Session to read.
   * @returns The authorized policy.
   * @throws When the Session has no auto-select model policy.
   */
  private requirePolicy(session: Session): ModelSelectionPolicy {
    const policy: ModelSelectionPolicy | undefined = subagentModelSelectionPolicy(this.policyHandle, session)
    if (policy === undefined || !policy.autoSelect) {
      throw new Error('subagent orchestration requires an auto-select model policy for this Session')
    }
    return policy
  }

  /**
   * Append the durable plan record.
   * @param session - Session whose log receives the record.
   * @param decision - The split decision.
   * @param planned - The plan that follows from it.
   */
  private record(session: Session, decision: OrchestrationDecision['kind'], planned: OrchestrationPlan): void {
    session.append('orchestration/plan', {
      version: 1,
      kind: planned.kind,
      decision,
      tasks: planned.assignments.length,
      assignments: planned.assignments.map(assignment => ({
        nature: assignment.nature,
        provider: assignment.route.provider,
        model: assignment.route.model,
        pool: assignment.pool,
        oversubscribed: assignment.oversubscribed,
      })),
      oversubscribed: planned.oversubscribed,
    })
  }

  /**
   * Release a child's reservation. Unknown children are ignored.
   * @param childId - Child session id to release.
   */
  private release(childId: SessionId): void {
    const pool = this.reservations.get(childId)
    if (pool === undefined) return
    this.reservations.delete(childId)
    this.ctx.subagentModelPools.release(pool)
  }
}

export const name = 'subagent-orchestration'
export default SubagentOrchestrationService
