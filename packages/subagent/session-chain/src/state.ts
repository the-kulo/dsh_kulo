/**
 * Pure Session Chain state machine and the event fold its projection runs.
 *
 * Every transition is a function of the durable event stream: the service
 * appends events, and the projection folds them into the same state the
 * service reads back.
 *
 * @module @deepseek-ai/dsh-session-chain/state
 */

import { brandString } from '@deepseek-ai/dsh-brand'
import { z } from 'zod'
import type { SessionEvent, SessionEventMap, SessionId } from '@deepseek-ai/dsh-session/types'
import type { SubagentStopReason } from '@deepseek-ai/dsh-subagent'
import { SessionChainError } from './error.ts'
import type {
  ChainAdvance,
  ChainId,
  ChainState,
  ChainTaskFailure,
  ChainTaskId,
  ChainTaskResult,
  ChainTaskSpec,
  ChainTaskState,
  ChainTaskStatus,
  ChainStatus,
} from './types.ts'

/** Checkpoint-safe state of every chain owned by one projected Session. */
export interface ChainProjectionState {
  /** Chains in creation order; the newest chain is last. */
  readonly chains: readonly ChainState[]
  /** Next `chain-<n>` number to assign. */
  readonly nextChainNumber: number
  /** Set when the fold rejected an event. */
  readonly failure?: string
}

/** Input for one chain creation. */
export interface CreateChainInput {
  readonly chainId: ChainId
  readonly managerSessionId: SessionId
  readonly title: string
  readonly maxRetries: number
  readonly tasks: readonly ChainTaskSpec[]
  readonly maxTasks: number
  readonly now: number
}

const nonNegativeSafeInteger = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const positiveSafeInteger = nonNegativeSafeInteger.min(1)
/** Zod schema for one branded chain identity. */
export const chainIdSchema = z.string().min(1).transform(value => brandString<ChainId>(value))
/** Zod schema for one branded task identity. */
export const chainTaskIdSchema = z.string().min(1).transform(value => brandString<ChainTaskId>(value))
/** Zod schema for one branded Session identity. */
export const sessionIdSchema = z.string().min(1).transform(value => brandString<SessionId>(value))
/** Zod schema for one child stop reason. */
export const stopReasonSchema = z.string().min(1) as z.ZodType<SubagentStopReason>

const taskResultSchema = z.object({ summary: z.string() }).strict() as z.ZodType<ChainTaskResult>
const taskFailureSchema = z.object({
  stopReason: stopReasonSchema,
  diagnostic: z.string().optional(),
}).strict() as z.ZodType<ChainTaskFailure>

const taskStateSchema = z.object({
  id: chainTaskIdSchema,
  prompt: z.string(),
  dependsOn: z.array(chainTaskIdSchema),
  advance: z.enum(['auto', 'ask']),
  maxRetries: nonNegativeSafeInteger,
  status: z.enum(['pending', 'running', 'retrying', 'succeeded', 'failed', 'skipped']),
  attempt: nonNegativeSafeInteger,
  childSessionId: sessionIdSchema.optional(),
  result: taskResultSchema.optional(),
  failure: taskFailureSchema.optional(),
  startedAt: nonNegativeSafeInteger.optional(),
  settledAt: nonNegativeSafeInteger.optional(),
  skipReason: z.string().optional(),
}).strict() as z.ZodType<ChainTaskState>

const chainStateSchema = z.object({
  chainId: chainIdSchema,
  managerSessionId: sessionIdSchema,
  title: z.string(),
  status: z.enum(['active', 'blocked', 'completed', 'aborted']),
  tasks: z.array(taskStateSchema),
  maxRetries: nonNegativeSafeInteger,
  createdAt: nonNegativeSafeInteger,
  updatedAt: nonNegativeSafeInteger,
  notice: z.string().optional(),
  failure: z.string().optional(),
}).strict() as z.ZodType<ChainState>

/** Persisted projection state schema. */
export const chainProjectionStateSchema = z.object({
  chains: z.array(chainStateSchema),
  nextChainNumber: positiveSafeInteger,
  failure: z.string().optional(),
}).strict() as z.ZodType<ChainProjectionState>

const createdEventSchema = z.object({
  version: z.literal(1),
  chainId: chainIdSchema,
  managerSessionId: sessionIdSchema,
  title: z.string(),
  maxRetries: nonNegativeSafeInteger,
  tasks: z.array(taskStateSchema),
  createdAt: nonNegativeSafeInteger,
}).strict() as z.ZodType<SessionEventMap['chain/created']>

const taskAddedEventSchema = z.object({
  version: z.literal(1),
  chainId: chainIdSchema,
  task: taskStateSchema,
}).strict() as z.ZodType<SessionEventMap['chain/task/added']>

const taskStartedEventSchema = z.object({
  version: z.literal(1),
  chainId: chainIdSchema,
  taskId: chainTaskIdSchema,
  attempt: positiveSafeInteger,
  childSessionId: sessionIdSchema,
  startedAt: nonNegativeSafeInteger,
}).strict() as z.ZodType<SessionEventMap['chain/task/started']>

const taskSettledEventSchema = z.object({
  version: z.literal(1),
  chainId: chainIdSchema,
  taskId: chainTaskIdSchema,
  attempt: positiveSafeInteger,
  outcome: z.enum(['succeeded', 'failed', 'retrying']),
  result: taskResultSchema.optional(),
  failure: taskFailureSchema.optional(),
  settledAt: nonNegativeSafeInteger,
}).strict() as z.ZodType<SessionEventMap['chain/task/settled']>

const taskRetriedEventSchema = z.object({
  version: z.literal(1),
  chainId: chainIdSchema,
  taskId: chainTaskIdSchema,
  retriedAt: nonNegativeSafeInteger,
}).strict() as z.ZodType<SessionEventMap['chain/task/retried']>

const taskSkippedEventSchema = z.object({
  version: z.literal(1),
  chainId: chainIdSchema,
  taskId: chainTaskIdSchema,
  reason: z.string(),
  skippedAt: nonNegativeSafeInteger,
}).strict() as z.ZodType<SessionEventMap['chain/task/skipped']>

const blockedEventSchema = z.object({
  version: z.literal(1),
  chainId: chainIdSchema,
  taskId: chainTaskIdSchema,
  reason: z.string(),
  diagnostic: z.string().optional(),
  blockedAt: nonNegativeSafeInteger,
}).strict() as z.ZodType<SessionEventMap['chain/blocked']>

const completedEventSchema = z.object({
  version: z.literal(1),
  chainId: chainIdSchema,
  summary: z.string(),
  completedAt: nonNegativeSafeInteger,
}).strict() as z.ZodType<SessionEventMap['chain/completed']>

const abortedEventSchema = z.object({
  version: z.literal(1),
  chainId: chainIdSchema,
  reason: z.string(),
  abortedAt: nonNegativeSafeInteger,
}).strict() as z.ZodType<SessionEventMap['chain/aborted']>

const CHAIN_ID_PATTERN = /^chain-(\d+)$/u

/**
 * Read the numeric suffix of a generated chain identity.
 * @param chainId - chain identity.
 * @returns the suffix, or zero for a non-generated identity.
 */
export function chainNumberOf(chainId: ChainId): number {
  const match = CHAIN_ID_PATTERN.exec(chainId)
  if (match === null) return 0
  const value = Number(match[1])
  return Number.isSafeInteger(value) ? value : 0
}

/**
 * Build the next generated chain identity.
 * @param nextChainNumber - next unused number.
 * @returns a `chain-<n>` identity.
 */
export function nextChainId(nextChainNumber: number): ChainId {
  return brandString<ChainId>(`chain-${nextChainNumber}`)
}

/** One task's resolved planning values. */
interface ResolvedTask {
  readonly id: ChainTaskId
  readonly prompt: string
  readonly dependsOn: readonly ChainTaskId[]
  readonly advance: ChainAdvance
  readonly maxRetries: number
}

/**
 * Validate and resolve task specs into durable pending task values.
 * @param specs - requested tasks.
 * @param maxRetries - chain default retry count.
 * @param maxTasks - deployment task ceiling.
 * @returns resolved tasks in request order.
 * @throws {SessionChainError} when the request is empty, oversized, malformed, or cyclic.
 */
function resolveTasks(
  specs: readonly ChainTaskSpec[],
  maxRetries: number,
  maxTasks: number,
): readonly ResolvedTask[] {
  if (specs.length === 0) throw new SessionChainError('a chain needs at least one task', 'CHAIN_INVALID_REQUEST')
  if (specs.length > maxTasks) {
    throw new SessionChainError(`a chain may hold at most ${maxTasks} tasks`, 'CHAIN_LIMIT_EXCEEDED')
  }
  if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) {
    throw new SessionChainError('maxRetries must be a non-negative safe integer', 'CHAIN_INVALID_REQUEST')
  }
  const ids = new Set<string>()
  const resolved: ResolvedTask[] = specs.map((spec, index) => {
    const id = spec.id?.trim() ?? ''
    const taskId = id.length > 0 ? id : `task-${index + 1}`
    if (ids.has(taskId)) {
      throw new SessionChainError(`task id "${taskId}" is repeated`, 'CHAIN_INVALID_REQUEST')
    }
    ids.add(taskId)
    if (spec.prompt.trim().length === 0) {
      throw new SessionChainError(`task "${taskId}" needs a non-empty prompt`, 'CHAIN_INVALID_REQUEST')
    }
    const taskRetries = spec.maxRetries ?? maxRetries
    if (!Number.isSafeInteger(taskRetries) || taskRetries < 0) {
      throw new SessionChainError(`task "${taskId}" maxRetries must be a non-negative safe integer`, 'CHAIN_INVALID_REQUEST')
    }
    return {
      id: brandString<ChainTaskId>(taskId),
      prompt: spec.prompt,
      dependsOn: (spec.dependsOn ?? []).map(dependency => brandString<ChainTaskId>(dependency)),
      advance: spec.advance ?? 'auto',
      maxRetries: taskRetries,
    }
  })
  const byId = new Map(resolved.map(task => [task.id, task]))
  for (const task of resolved) {
    const seen = new Set<string>()
    for (const dependency of task.dependsOn) {
      if (dependency === task.id) {
        throw new SessionChainError(`task "${task.id}" cannot depend on itself`, 'CHAIN_INVALID_REQUEST')
      }
      if (seen.has(dependency)) {
        throw new SessionChainError(`task "${task.id}" repeats dependency "${dependency}"`, 'CHAIN_INVALID_REQUEST')
      }
      if (!byId.has(dependency)) {
        throw new SessionChainError(`task "${task.id}" depends on missing task "${dependency}"`, 'CHAIN_INVALID_REQUEST')
      }
      seen.add(dependency)
    }
  }
  assertAcyclic(resolved)
  return resolved
}

/** Reject a dependency cycle in resolved tasks. */
function assertAcyclic(tasks: readonly ResolvedTask[]): void {
  const byId = new Map(tasks.map(task => [task.id, task]))
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: ChainTaskId): void => {
    if (visiting.has(id)) {
      throw new SessionChainError(`task dependency cycle includes "${id}"`, 'CHAIN_INVALID_REQUEST')
    }
    if (visited.has(id)) return
    const task = byId.get(id)
    if (task === undefined) return
    visiting.add(id)
    for (const dependency of task.dependsOn) visit(dependency)
    visiting.delete(id)
    visited.add(id)
  }
  for (const task of tasks) visit(task.id)
}

/**
 * Build the initial chain state for one creation event.
 * @param input - chain identity, manager, title, tasks, and time.
 * @returns the pending chain state.
 * @throws {SessionChainError} when the request is invalid.
 */
export function createChain(input: CreateChainInput): ChainState {
  if (input.title.trim().length === 0) {
    throw new SessionChainError('a chain needs a non-empty title', 'CHAIN_INVALID_REQUEST')
  }
  const resolved = resolveTasks(input.tasks, input.maxRetries, input.maxTasks)
  const tasks: ChainTaskState[] = resolved.map(task => ({
    id: task.id,
    prompt: task.prompt,
    dependsOn: task.dependsOn,
    advance: task.advance,
    maxRetries: task.maxRetries,
    status: 'pending',
    attempt: 0,
  }))
  return {
    chainId: input.chainId,
    managerSessionId: input.managerSessionId,
    title: input.title,
    status: 'active',
    tasks,
    maxRetries: input.maxRetries,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

/**
 * Recompute a chain's status from its task statuses.
 * @param chain - current chain value.
 * @returns `aborted` stays aborted; a terminal failure blocks; any live task keeps the chain active.
 */
export function recomputeStatus(chain: ChainState): ChainStatus {
  if (chain.status === 'aborted') return 'aborted'
  if (chain.tasks.some(task => task.status === 'failed')) return 'blocked'
  if (chain.tasks.some(task => task.status === 'pending' || task.status === 'running' || task.status === 'retrying')) {
    return 'active'
  }
  return 'completed'
}

/**
 * Tasks that may start now: pending tasks whose dependencies all succeeded or were skipped.
 * @param chain - current chain value.
 * @returns ready tasks in creation order; empty unless the chain is active.
 */
export function readyTasks(chain: ChainState): readonly ChainTaskState[] {
  if (chain.status !== 'active') return []
  return chain.tasks.filter((task) => {
    if (task.status !== 'pending') return false
    return task.dependsOn.every((dependency) => {
      const blocker = chain.tasks.find(candidate => candidate.id === dependency)
      return blocker !== undefined && (blocker.status === 'succeeded' || blocker.status === 'skipped')
    })
  })
}

/**
 * Whether every task reached a terminal state.
 * @param chain - current chain value.
 * @returns true when no task is pending, running, or retrying.
 */
export function chainSettled(chain: ChainState): boolean {
  return chain.tasks.every(task =>
    task.status === 'succeeded' || task.status === 'failed' || task.status === 'skipped',
  )
}

/**
 * Replace one task, preserving order.
 * @param chain - current chain value.
 * @param taskId - task to replace.
 * @param update - replacement computation.
 * @param at - committed event time.
 * @returns the next chain value.
 */
function replaceTask(
  chain: ChainState,
  taskId: ChainTaskId,
  update: (task: ChainTaskState) => ChainTaskState,
  at: number,
): ChainState {
  const tasks = chain.tasks.map(task => task.id === taskId ? update(task) : task)
  return { ...chain, tasks, updatedAt: Math.max(chain.updatedAt, at) }
}

/** Replace one chain, preserving order. */
function replaceChain(state: ChainProjectionState, chain: ChainState): ChainProjectionState {
  return { ...state, chains: state.chains.map(candidate => candidate.chainId === chain.chainId ? chain : candidate) }
}

/** Find one chain, or fail with a corruption error. */
function requireChain(state: ChainProjectionState, chainId: ChainId): ChainState {
  const chain = state.chains.find(candidate => candidate.chainId === chainId)
  if (chain === undefined) throw new SessionChainError(`chain "${chainId}" is not in the projection`, 'CHAIN_STATE_CORRUPT')
  return chain
}

/** Find one task, or fail with a corruption error. */
function requireTask(chain: ChainState, taskId: ChainTaskId): ChainTaskState {
  const task = chain.tasks.find(candidate => candidate.id === taskId)
  if (task === undefined) throw new SessionChainError(`task "${taskId}" is not in chain "${chain.chainId}"`, 'CHAIN_STATE_CORRUPT')
  return task
}

/** Keep at most `maxChains` chains, dropping the oldest settled ones first. */
function trimChains(chains: readonly ChainState[], maxChains: number): readonly ChainState[] {
  if (chains.length <= maxChains) return chains
  const kept = [...chains]
  while (kept.length > maxChains) {
    const index = kept.findIndex(chain => chain.status === 'completed' || chain.status === 'aborted')
    if (index < 0) break
    kept.splice(index, 1)
  }
  return kept
}

/** Recompute one chain's status and keep its reference when nothing changed. */
function withRecomputedStatus(chain: ChainState): ChainState {
  const status = recomputeStatus(chain)
  return status === chain.status ? chain : { ...chain, status }
}

/** Map one settled outcome to its durable task status. */
function settledStatus(outcome: 'succeeded' | 'failed' | 'retrying'): ChainTaskStatus {
  switch (outcome) {
    case 'succeeded': return 'succeeded'
    case 'retrying': return 'retrying'
    case 'failed': return 'failed'
  }
}

/**
 * Fold one committed Session event into the chain projection.
 * @param state - current projection state.
 * @param event - committed Session event.
 * @param maxChains - retained chain ceiling.
 * @returns the next projection state; the same reference for unrelated events.
 */
export function applyChainEvent(
  state: ChainProjectionState,
  event: SessionEvent,
  maxChains: number,
): ChainProjectionState {
  try {
    switch (event.type) {
      case 'chain/created': {
        const data = createdEventSchema.parse(event.data)
        const chain: ChainState = {
          chainId: data.chainId,
          managerSessionId: data.managerSessionId,
          title: data.title,
          status: 'active',
          tasks: data.tasks,
          maxRetries: data.maxRetries,
          createdAt: data.createdAt,
          updatedAt: data.createdAt,
        }
        const chains = trimChains([...state.chains, chain], maxChains)
        return { ...state, chains, nextChainNumber: Math.max(state.nextChainNumber, chainNumberOf(data.chainId) + 1) }
      }
      case 'chain/task/added': {
        const data = taskAddedEventSchema.parse(event.data)
        const chain = requireChain(state, data.chainId)
        if (chain.tasks.some(task => task.id === data.task.id)) return state
        const next = withRecomputedStatus({
          ...chain,
          tasks: [...chain.tasks, data.task],
          updatedAt: Math.max(chain.updatedAt, event.time),
        })
        return replaceChain(state, next)
      }
      case 'chain/task/started': {
        const data = taskStartedEventSchema.parse(event.data)
        const chain = requireChain(state, data.chainId)
        const task = requireTask(chain, data.taskId)
        if (task.status === 'running' && task.attempt === data.attempt) return state
        const next = replaceTask(chain, data.taskId, current => ({
          ...current,
          status: 'running',
          attempt: data.attempt,
          childSessionId: data.childSessionId,
          startedAt: data.startedAt,
          result: undefined,
          failure: undefined,
          settledAt: undefined,
          skipReason: undefined,
        }), data.startedAt)
        return replaceChain(state, withRecomputedStatus({ ...next, updatedAt: data.startedAt }))
      }
      case 'chain/task/settled': {
        const data = taskSettledEventSchema.parse(event.data)
        const chain = requireChain(state, data.chainId)
        const task = requireTask(chain, data.taskId)
        if (task.attempt !== data.attempt) return state
        if (task.status === 'succeeded' || task.status === 'failed' || task.status === 'skipped') return state
        const status = settledStatus(data.outcome)
        const next = replaceTask(chain, data.taskId, current => ({
          ...current,
          status,
          ...data.result === undefined ? {} : { result: data.result },
          ...data.failure === undefined ? {} : { failure: data.failure },
          settledAt: data.settledAt,
        }), data.settledAt)
        return replaceChain(state, withRecomputedStatus({ ...next, updatedAt: data.settledAt }))
      }
      case 'chain/task/retried': {
        const data = taskRetriedEventSchema.parse(event.data)
        const chain = requireChain(state, data.chainId)
        const task = requireTask(chain, data.taskId)
        if (task.status !== 'failed') return state
        const next = replaceTask(chain, data.taskId, current => ({
          ...current,
          status: 'pending',
          result: undefined,
          failure: undefined,
          settledAt: undefined,
          skipReason: undefined,
        }), data.retriedAt)
        return replaceChain(state, withRecomputedStatus({ ...next, updatedAt: data.retriedAt }))
      }
      case 'chain/task/skipped': {
        const data = taskSkippedEventSchema.parse(event.data)
        const chain = requireChain(state, data.chainId)
        const task = requireTask(chain, data.taskId)
        if (task.status === 'skipped' || task.status === 'succeeded') return state
        const next = replaceTask(chain, data.taskId, current => ({
          ...current,
          status: 'skipped',
          skipReason: data.reason,
          settledAt: data.skippedAt,
        }), data.skippedAt)
        return replaceChain(state, withRecomputedStatus({ ...next, updatedAt: data.skippedAt }))
      }
      case 'chain/blocked': {
        const data = blockedEventSchema.parse(event.data)
        const chain = requireChain(state, data.chainId)
        if (chain.status === 'aborted' || chain.status === 'completed') return state
        const notice = data.diagnostic === undefined ? data.reason : `${data.reason}: ${data.diagnostic}`
        return replaceChain(state, { ...chain, status: 'blocked', notice, updatedAt: data.blockedAt })
      }
      case 'chain/completed': {
        const data = completedEventSchema.parse(event.data)
        const chain = requireChain(state, data.chainId)
        if (chain.status === 'aborted') return state
        return replaceChain(state, { ...chain, status: 'completed', notice: data.summary, updatedAt: data.completedAt })
      }
      case 'chain/aborted': {
        const data = abortedEventSchema.parse(event.data)
        const chain = requireChain(state, data.chainId)
        if (chain.status === 'aborted') return state
        return replaceChain(state, { ...chain, status: 'aborted', notice: data.reason, updatedAt: data.abortedAt })
      }
      default:
        return state
    }
  } catch (error: unknown) {
    /* v8 ignore next -- the owned fold throws only typed SessionChainError values. */
    return { ...state, failure: state.failure ?? (error instanceof Error ? error.message : String(error)) }
  }
}

/**
 * Find the newest chain owned by one manager Session.
 * @param state - projection state.
 * @param managerSessionId - manager Session identity.
 * @returns the newest chain, or undefined.
 */
export function latestChainFor(state: ChainProjectionState, managerSessionId: SessionId): ChainState | undefined {
  for (let index = state.chains.length - 1; index >= 0; index -= 1) {
    const chain = state.chains[index]
    if (chain !== undefined && chain.managerSessionId === managerSessionId) return chain
  }
  return undefined
}

/**
 * Find the newest chain needing a manager decision.
 * @param state - projection state.
 * @param managerSessionId - manager Session identity.
 * @returns the newest blocked chain, or the newest non-aborted chain when none is blocked.
 */
export function decisionChainFor(state: ChainProjectionState, managerSessionId: SessionId): ChainState | undefined {
  const owned = state.chains.filter(chain => chain.managerSessionId === managerSessionId && chain.status !== 'aborted')
  for (let index = owned.length - 1; index >= 0; index -= 1) {
    const chain = owned[index]
    if (chain !== undefined && chain.status === 'blocked') return chain
  }
  return owned.at(-1)
}
