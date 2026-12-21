/**
 * Per-Session token usage fold as a Host session projection.
 *
 * The fold is the projection state itself, so the persisted projection cache
 * checkpoints it per Session revision and a cold read restores it without
 * replaying the log. Fork-inherited events are skipped: their usage already
 * lives in the ancestor Session's own fold.
 */

import { z } from 'zod'
import type { TokenUsage } from '@deepseek-ai/dsh-llm/types'
import type {} from '@deepseek-ai/dsh-llm-retry/types'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { addUsage, shanghaiDay, shanghaiHour } from './usage.ts'
import type { UsageBucketSummary, UsageTotals } from './types.ts'

/** Projection key owned by the usage dashboard. */
export const TOKEN_USAGE_KEY = 'usageDashboardTokenUsage'

const totalsSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  cachedTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  requests: z.number().int().nonnegative(),
}).strict()

const routeSchema = z.object({ provider: z.string().min(1), model: z.string().min(1) }).strict()
const bucketSchema = totalsSchema.extend({
  date: z.string(), hour: z.number().int().min(0).max(23), provider: z.string(), model: z.string(),
}).strict()
const lastSchema = z.object({
  turn: z.number().int().nonnegative(), step: z.number().int().nonnegative(),
  bucket: bucketSchema,
}).strict()

/** Persisted fold state: one hourly provider/model row per used route sample. */
export const tokenUsageState = z.object({
  /** First owned sequence number; fork-inherited events below it are not counted. */
  ownedFrom: z.number().int().nonnegative(),
  /** Route announced by the latest request header, used when a sample carries no route. */
  requestRoute: routeSchema.nullable(),
  /** Last counted sample, so a retried Step replaces instead of doubles it. */
  last: lastSchema.nullable(),
  buckets: z.array(bucketSchema),
  /** Some provider usage could not be attributed to a non-empty actual route. */
  incomplete: z.boolean(),
}).strict()

/** One Session's folded usage. */
export type TokenUsageFold = z.infer<typeof tokenUsageState>

/**
 * Start an empty fold after any inherited fork prefix already counted in its ancestor.
 * @param ownedFrom - First owned sequence number; defaults to zero.
 * @returns A fold with no request route, usage sample, aggregate rows, or omitted usage.
 */
export function emptyUsageFold(ownedFrom = 0): TokenUsageFold {
  return { ownedFrom, requestRoute: null, last: null, buckets: [], incomplete: false }
}

/** Extract the actual successful-message route, including delegated Sessions. */
function messageRoute(event: SessionEvent<'assistant/message'>): { provider: string; model: string } | undefined {
  const { provider, model } = event.data.message.source
  return provider.length > 0 && model.length > 0 ? { provider, model } : undefined
}

/** The provider-reported usage of one sample event, when it carries any. */
function usageOf(event: SessionEvent): TokenUsage | undefined {
  if (event.type === 'assistant/message' && event.data.usage !== undefined) return event.data.usage
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return undefined
  for (let index = event.data.stream.length - 1; index >= 0; index -= 1) {
    const record = event.data.stream[index]
    if (record?.type === 'chunk' && record.chunk.type === 'usage') return record.chunk.usage
  }
  return undefined
}

/** Convert one provider sample into counted totals. */
function tokensOf(usage: TokenUsage): UsageTotals {
  const cachedTokens = (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
  return {
    inputTokens: usage.inputTokens,
    cachedTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.inputTokens + cachedTokens + usage.outputTokens,
    requests: 1,
  }
}

/**
 * Add or remove one bucket's totals in a copied row list.
 * @param buckets - rows to copy and adjust.
 * @param bucket - sample row to apply.
 * @param direction - one adds the row, minus one removes it.
 * @returns the adjusted rows; a row whose requests drop to zero disappears.
 */
function applyBucket(
  buckets: readonly UsageBucketSummary[],
  bucket: UsageBucketSummary,
  direction: number,
): UsageBucketSummary[] {
  const next = buckets.map(candidate => candidate)
  const index = next.findIndex(candidate => candidate.date === bucket.date
    && candidate.hour === bucket.hour && candidate.provider === bucket.provider && candidate.model === bucket.model)
  if (index < 0) {
    if (direction > 0) next.push(bucket)
    return next
  }
  const current = next[index]
  if (current === undefined) throw new Error('usage bucket index missing')
  const updated: UsageBucketSummary = {
    date: bucket.date, hour: bucket.hour, provider: bucket.provider, model: bucket.model,
    ...addUsage(current, bucket, direction),
  }
  if (updated.requests === 0) next.splice(index, 1)
  else next[index] = updated
  return next
}

/**
 * Fold one committed event with token-meter's last-sample/retry accounting semantics.
 * Uninteresting events return the same state reference, which the projection
 * drive reads as "no downstream work".
 * @param state - the fold covering all prior events.
 * @param event - the next committed Session event.
 * @returns the next fold, or the same reference when this event changes nothing.
 */
export function foldUsageEvent(state: TokenUsageFold, event: SessionEvent): TokenUsageFold {
  // A fork re-appends its ancestor's events; that usage belongs to the ancestor's own fold.
  if (event.seq < state.ownedFrom) return state
  if (event.type === 'request/header') {
    const { provider, model } = event.data.header.config
    const requestRoute = provider.length > 0 && model.length > 0 ? { provider, model } : null
    return { ...state, requestRoute }
  }
  if (event.type === 'llm/retry-started') {
    if (state.last?.turn !== event.data.turn || state.last.step !== event.data.step) return state
    // The retried Step re-samples the same request, so its previous sample is not usage.
    return { ...state, last: null }
  }
  const usage = usageOf(event)
  if (usage === undefined) return state
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return state
  const route = event.type === 'assistant/message' ? messageRoute(event) : state.requestRoute
  if (route === undefined || route === null) return { ...state, incomplete: true }
  const { turn, step } = event.data
  const replaced = state.last?.turn === turn && state.last.step === step
    ? applyBucket(state.buckets, state.last.bucket, -1)
    : state.buckets
  const bucket: UsageBucketSummary = {
    date: shanghaiDay(event.time), hour: shanghaiHour(event.time),
    provider: route.provider, model: route.model, ...tokensOf(usage),
  }
  return { ...state, buckets: applyBucket(replaced, bucket, 1), last: { turn, step, bucket } }
}

/**
 * Flatten fold rows for the shared wire aggregator.
 * @param folds - folded Session states to flatten.
 * @returns Every folded hour/provider/model row in fold and bucket iteration order.
 */
export function foldedUsageRows(folds: Iterable<TokenUsageFold>): UsageBucketSummary[] {
  return [...folds].flatMap(fold => fold.buckets)
}

/** Host-only token usage fold; the projection cache checkpoints it per Session. */
export const tokenUsageDefinition = {
  key: TOKEN_USAGE_KEY,
  stateSchema: tokenUsageState,
  init: (_header, inheritedEventCount) => emptyUsageFold(inheritedEventCount),
  apply: foldUsageEvent,
  stateVersion: 1,
} satisfies ProjectionDefinition<typeof TOKEN_USAGE_KEY, TokenUsageFold>
