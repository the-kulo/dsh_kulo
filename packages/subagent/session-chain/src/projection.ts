/**
 * Session Chain projection: durable per-Session chain state and its client view.
 * @module @deepseek-ai/dsh-session-chain/projection
 */

import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { ChainProjection, ChainTaskView, ChainView } from './types.ts'
import type { ChainState, ChainTaskState } from './types.ts'
import {
  applyChainEvent,
  chainIdSchema,
  chainProjectionStateSchema,
  chainTaskIdSchema,
  sessionIdSchema,
  stopReasonSchema,
  type ChainProjectionState,
} from './state.ts'

const taskViewSchema = z.object({
  id: chainTaskIdSchema,
  prompt: z.string(),
  dependsOn: z.array(chainTaskIdSchema),
  status: z.enum(['pending', 'running', 'retrying', 'succeeded', 'failed', 'skipped']),
  attempt: z.number().int().nonnegative(),
  maxRetries: z.number().int().nonnegative(),
  advance: z.enum(['auto', 'ask']),
  childSessionId: sessionIdSchema.optional(),
  result: z.object({ summary: z.string() }).strict().optional(),
  failure: z.object({ stopReason: stopReasonSchema, diagnostic: z.string().optional() }).strict().optional(),
  skipReason: z.string().optional(),
}).strict() as z.ZodType<ChainTaskView>

const chainViewSchema = z.object({
  chainId: chainIdSchema,
  title: z.string(),
  status: z.enum(['active', 'blocked', 'completed', 'aborted']),
  tasks: z.array(taskViewSchema),
  maxRetries: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  notice: z.string().optional(),
}).strict() as z.ZodType<ChainView>

const projectionSchema = z.object({
  chains: z.array(chainViewSchema),
}).strict() as z.ZodType<ChainProjection>

/** Client views keyed by their chain collection. */
const projectionViews = new WeakMap<readonly ChainState[], ChainProjection>()

/** Build one bounded task view. */
function taskView(task: ChainTaskState): ChainTaskView {
  return {
    id: task.id,
    prompt: task.prompt,
    dependsOn: [...task.dependsOn],
    status: task.status,
    attempt: task.attempt,
    maxRetries: task.maxRetries,
    advance: task.advance,
    ...task.childSessionId === undefined ? {} : { childSessionId: task.childSessionId },
    ...task.result === undefined ? {} : { result: task.result },
    ...task.failure === undefined ? {} : { failure: task.failure },
    ...task.skipReason === undefined ? {} : { skipReason: task.skipReason },
  }
}

/**
 * Build one bounded chain view.
 * @param chain - durable chain value.
 * @returns the client view.
 */
export function chainView(chain: ChainState): ChainView {
  return {
    chainId: chain.chainId,
    title: chain.title,
    status: chain.status,
    tasks: chain.tasks.map(taskView),
    maxRetries: chain.maxRetries,
    createdAt: chain.createdAt,
    updatedAt: chain.updatedAt,
    ...chain.notice === undefined ? {} : { notice: chain.notice },
  }
}

/**
 * Client view of one chain projection state, reused while the chain collection is unchanged.
 * @param state - current projection state.
 * @returns the bounded client view.
 */
export function chainProjectionView(state: ChainProjectionState): ChainProjection {
  const cached = projectionViews.get(state.chains)
  if (cached !== undefined) return cached
  const view: ChainProjection = { chains: state.chains.map(chainView) }
  projectionViews.set(state.chains, view)
  return view
}

/** Projection unit returned by {@link chainProjectionDefinition}, with its required wire block. */
export type SessionChainProjectionDefinition =
  ProjectionDefinition<'sessionChain', ChainProjectionState> & {
    readonly wire: NonNullable<ProjectionDefinition<'sessionChain', ChainProjectionState>['wire']>
  }

/**
 * Build the projection unit for one retained-chain ceiling.
 * @param maxChains - maximum chains retained in the projection.
 * @returns the Session Chain projection definition.
 */
export function chainProjectionDefinition(maxChains: number): SessionChainProjectionDefinition {
  return {
    key: 'sessionChain',
    stateVersion: 1,
    stateSchema: chainProjectionStateSchema,
    init: () => ({ chains: [], nextChainNumber: 1 }),
    apply: (state, event) => applyChainEvent(state, event, maxChains),
    wire: { viewSchema: projectionSchema, view: chainProjectionView },
  } satisfies ProjectionDefinition<'sessionChain', ChainProjectionState>
}
