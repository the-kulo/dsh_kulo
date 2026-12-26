/**
 * Public Session Chain types, durable Session events, and service requests.
 *
 * A chain is one manager Session's ordered (or DAG-shaped) sequence of child
 * tasks. Each task runs in its own child Session; the manager advances the
 * chain from task signals rather than by polling.
 *
 * @module @deepseek-ai/dsh-session-chain/types
 */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SubagentStopReason } from '@deepseek-ai/dsh-subagent'

/** Identity of one chain owned by a manager Session. */
export type ChainId = Branded<'ChainId'>

/**
 * Brand a raw chain identity.
 * @param id - raw identity.
 * @returns the same string branded as a chain identity.
 */
export function ChainId(id: string): ChainId {
  return id as ChainId
}

/** Identity of one task within a chain. */
export type ChainTaskId = Branded<'ChainTaskId'>

/**
 * Brand a raw task identity.
 * @param id - raw identity, unique within its chain.
 * @returns the same string branded as a task identity.
 */
export function ChainTaskId(id: string): ChainTaskId {
  return id as ChainTaskId
}

/** Durable chain lifecycle. */
export type ChainStatus = 'active' | 'blocked' | 'completed' | 'aborted'

/** Durable task lifecycle. `retrying` is the settled-but-not-restarted state. */
export type ChainTaskStatus = 'pending' | 'running' | 'retrying' | 'succeeded' | 'failed' | 'skipped'

/** How a successful task hands the chain onward. */
export type ChainAdvance =
  /** Dependents start automatically; the manager is not woken. */
  | 'auto'
  /** The manager is woken with the result and decides whether to advance. */
  | 'ask'

/** Bounded account of one successful child. */
export interface ChainTaskResult {
  /** One-line-to-few-line child summary, bounded by the service's `summaryChars`. */
  readonly summary: string
}

/** Bounded account of one failed child. */
export interface ChainTaskFailure {
  /** Exact child stop reason. */
  readonly stopReason: SubagentStopReason
  /** Provider-authored diagnostic, bounded by the service's `summaryChars`. */
  readonly diagnostic?: string
}

/** One task supplied when a chain is created or extended. */
export interface ChainTaskSpec {
  /** Optional stable identity; omission selects the next `task-<n>`. */
  readonly id?: string
  /** Complete child prompt. `{{handoff}}` is replaced with the dependency summaries. */
  readonly prompt: string
  /** Task identities that must succeed or be skipped before this task starts. */
  readonly dependsOn?: readonly string[]
  /** Advancement policy; omission uses `auto`. */
  readonly advance?: ChainAdvance
  /** Retries after the first attempt for this task; omission uses the chain default. */
  readonly maxRetries?: number
}

/** One durable task value. */
export interface ChainTaskState {
  /** Task identity, unique within the chain. */
  readonly id: ChainTaskId
  /** Complete child prompt. */
  readonly prompt: string
  /** Task identities this task waits for. */
  readonly dependsOn: readonly ChainTaskId[]
  /** Advancement policy. */
  readonly advance: ChainAdvance
  /** Retries after the first attempt. */
  readonly maxRetries: number
  /** Current lifecycle. */
  readonly status: ChainTaskStatus
  /** Last started attempt, counting from one; zero before the first start. */
  readonly attempt: number
  /** Child Session identity of the last attempt. */
  readonly childSessionId?: SessionId | undefined
  /** Bounded success account. */
  readonly result?: ChainTaskResult | undefined
  /** Bounded failure account. */
  readonly failure?: ChainTaskFailure | undefined
  /** Reason recorded when a manager decision skipped the task. */
  readonly skipReason?: string | undefined
  /** Start time of the last attempt, in epoch milliseconds. */
  readonly startedAt?: number | undefined
  /** Settlement time of the last attempt, in epoch milliseconds. */
  readonly settledAt?: number | undefined
}

/** One durable chain value. */
export interface ChainState {
  /** Chain identity, unique within the manager Session. */
  readonly chainId: ChainId
  /** Manager Session whose log owns the chain events. */
  readonly managerSessionId: SessionId
  /** Human-readable objective. */
  readonly title: string
  /** Current lifecycle. */
  readonly status: ChainStatus
  /** Tasks in creation order. */
  readonly tasks: readonly ChainTaskState[]
  /** Retries after the first attempt, applied to tasks without their own limit. */
  readonly maxRetries: number
  /** Creation time, in epoch milliseconds. */
  readonly createdAt: number
  /** Time of the last accepted event, in epoch milliseconds. */
  readonly updatedAt: number
  /** One-line account of why the chain is blocked, completed, or aborted. */
  readonly notice?: string
  /** Set when the durable projection rejected an event. */
  readonly failure?: string
}

/** Bounded client view of one task. */
export interface ChainTaskView {
  readonly id: ChainTaskId
  readonly prompt: string
  readonly dependsOn: ChainTaskId[]
  readonly status: ChainTaskStatus
  readonly attempt: number
  readonly maxRetries: number
  readonly advance: ChainAdvance
  readonly childSessionId?: SessionId
  readonly result?: ChainTaskResult
  readonly failure?: ChainTaskFailure
  readonly skipReason?: string
}

/** Bounded client view of one chain. */
export interface ChainView {
  readonly chainId: ChainId
  readonly title: string
  readonly status: ChainStatus
  readonly tasks: ChainTaskView[]
  readonly maxRetries: number
  readonly createdAt: number
  readonly updatedAt: number
  readonly notice?: string
}

/** Client projection of every chain owned by the projected Session. */
export interface ChainProjection {
  /** Chains in creation order; the newest chain is last. */
  readonly chains: ChainView[]
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Every chain owned by the projected manager Session. */
    sessionChain: ChainProjection
  }
}

/** Service configuration resolved from `cordis.yml`. */
export interface Config {
  /** Registered `ctx.subagents` provider used for chain children. */
  readonly provider?: string
  /** Retries after the first attempt; defaults to 3. */
  readonly maxRetries?: number
  /** Maximum tasks one chain may hold; defaults to 32. */
  readonly maxTasks?: number
  /** Maximum chains one manager Session retains in its projection; defaults to 16. */
  readonly maxChains?: number
  /** Maximum characters of dependency summaries substituted into `{{handoff}}`; defaults to 4000. */
  readonly handoffChars?: number
  /** Maximum characters of one child summary retained in the projection; defaults to 2000. */
  readonly summaryChars?: number
}

/** Input for creating one chain. */
export interface CreateChainRequest {
  /** Human-readable objective. */
  readonly title: string
  /** Tasks to schedule; at least one. */
  readonly tasks: readonly ChainTaskSpec[]
  /** Retries after the first attempt for tasks without their own limit. */
  readonly maxRetries?: number
}

/** Manager decisions on a chain. */
export type ChainDecision = 'advance' | 'retry' | 'skip' | 'stop'

/** Input for one manager decision. */
export interface ChainDecisionRequest {
  /** Target chain; omission selects the manager's newest non-aborted chain. */
  readonly chainId?: string
  /** Decision to apply. */
  readonly decision: ChainDecision
  /** Target task for `retry` and `skip`. */
  readonly taskId?: string
  /** Optional manager note retained in the decision event. */
  readonly note?: string
}

/** Input for reading chain state. */
export interface ChainStatusRequest {
  /** Target chain; omission selects the manager's newest chain. */
  readonly chainId?: string
}

/** Input for aborting a chain. */
export interface ChainAbortRequest {
  /** Target chain; omission selects the manager's newest non-aborted chain. */
  readonly chainId?: string
  /** Optional human reason retained in the abort event. */
  readonly reason?: string
}

/** `chain/created` payload. */
export interface ChainCreatedEvent {
  readonly version: 1
  readonly chainId: ChainId
  readonly managerSessionId: SessionId
  readonly title: string
  readonly maxRetries: number
  readonly tasks: readonly ChainTaskState[]
  readonly createdAt: number
}

/** `chain/task/added` payload. */
export interface ChainTaskAddedEvent {
  readonly version: 1
  readonly chainId: ChainId
  readonly task: ChainTaskState
}

/** `chain/task/started` payload. */
export interface ChainTaskStartedEvent {
  readonly version: 1
  readonly chainId: ChainId
  readonly taskId: ChainTaskId
  readonly attempt: number
  readonly childSessionId: SessionId
  readonly startedAt: number
}

/** `chain/task/settled` payload. */
export interface ChainTaskSettledEvent {
  readonly version: 1
  readonly chainId: ChainId
  readonly taskId: ChainTaskId
  readonly attempt: number
  readonly outcome: 'succeeded' | 'failed' | 'retrying'
  readonly result?: ChainTaskResult
  readonly failure?: ChainTaskFailure
  readonly settledAt: number
}

/** `chain/task/retried` payload: a manager decision resets one failed task to pending. */
export interface ChainTaskRetriedEvent {
  readonly version: 1
  readonly chainId: ChainId
  readonly taskId: ChainTaskId
  readonly retriedAt: number
}

/** `chain/task/skipped` payload. */
export interface ChainTaskSkippedEvent {
  readonly version: 1
  readonly chainId: ChainId
  readonly taskId: ChainTaskId
  readonly reason: string
  readonly skippedAt: number
}

/** `chain/decision` payload: an audit record of a manager decision. */
export interface ChainDecisionEvent {
  readonly version: 1
  readonly chainId: ChainId
  readonly taskId?: ChainTaskId
  readonly decision: ChainDecision
  readonly note?: string
  readonly decidedAt: number
}

/** `chain/blocked` payload. */
export interface ChainBlockedError {
  readonly version: 1
  readonly chainId: ChainId
  readonly taskId: ChainTaskId
  readonly reason: string
  readonly diagnostic?: string
  readonly blockedAt: number
}

/** `chain/completed` payload. */
export interface ChainCompletedEvent {
  readonly version: 1
  readonly chainId: ChainId
  readonly summary: string
  readonly completedAt: number
}

/** `chain/aborted` payload. */
export interface ChainAbortedEvent {
  readonly version: 1
  readonly chainId: ChainId
  readonly reason: string
  readonly abortedAt: number
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Whole chain value; stored only in the manager Session. */
    'chain/created': ChainCreatedEvent
    /** One task appended to an existing chain. */
    'chain/task/added': ChainTaskAddedEvent
    /** One attempt started in a child Session. */
    'chain/task/started': ChainTaskStartedEvent
    /** One attempt settled; `retrying` records a failure that will be retried. */
    'chain/task/settled': ChainTaskSettledEvent
    /** A manager decision reset one failed task to pending. */
    'chain/task/retried': ChainTaskRetriedEvent
    /** A manager decision skipped one task. */
    'chain/task/skipped': ChainTaskSkippedEvent
    /** Audit record of a manager decision. */
    'chain/decision': ChainDecisionEvent
    /** The chain stopped advancing after a terminal failure. */
    'chain/blocked': ChainBlockedError
    /** Every task succeeded or was skipped. */
    'chain/completed': ChainCompletedEvent
    /** The manager aborted the chain. */
    'chain/aborted': ChainAbortedEvent
  }
}

/** Model-facing source of one chain signal delivered to the manager. */
export interface ChainSignalSource {
  readonly kind: 'chain-signal'
  readonly form: 'notice'
  /** One-line account of the signal. */
  readonly summary: string
  /** Chain that produced the signal. */
  readonly chainId: ChainId
  /** Chain status at signal time. */
  readonly status: ChainStatus
  /** Task the signal concerns, when any. */
  readonly taskId?: ChainTaskId
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'chain-signal': ChainSignalSource
  }
}
