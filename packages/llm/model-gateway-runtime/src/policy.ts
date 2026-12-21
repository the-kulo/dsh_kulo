/**
 * Pure sticky-pool and daily-quota policy for the model gateway runtime.
 *
 * The listeners in `index.ts` own the session-bound state (binding cache,
 * scanned set, route memory, usage ledger); every decision they make reads
 * from the functions here so the policy is unit-testable without a harness.
 *
 * @module @deepseek-ai/dsh-model-gateway-runtime/policy
 */

import { poolContains, resolveModelPool } from '@deepseek-ai/dsh-model-gateway'
import type { ModelGatewayPool } from '@deepseek-ai/dsh-model-gateway'

/** One ranked failover candidate route. */
export interface CandidateRoute {
  readonly provider: string
  readonly model: string
}

/** Token accounting of one model call, as reported on `assistant/message`. */
export interface UsageBlock {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly totalTokens?: number | undefined
  readonly cacheReadTokens?: number | undefined
  readonly cacheWriteTokens?: number | undefined
}

/**
 * Local-day bucket key for the quota ledger. The gateway counts one day per
 * process-local calendar day; the counter resets when the day rolls over.
 * @param now - the clock reading to bucket.
 * @returns the `YYYY-MM-DD` local-day key.
 */
export function dayKey(now: Date): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Token count of one reported usage block: the provider total when present,
 * otherwise the sum of the disjoint parts (uncached input, output, and both
 * cache fields).
 * @param usage - the usage block reported for one model call.
 * @returns non-negative token count charged to the call's pool.
 */
export function usageTokens(usage: UsageBlock): number {
  return usage.totalTokens ?? usage.inputTokens + usage.outputTokens
    + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
}

/** One pool's token usage inside one local day. */
interface LedgerDay {
  readonly day: string
  tokens: number
}

/**
 * In-memory per-pool daily token ledger. An entry for another day resets to
 * zero on first use, so a day rollover needs no timer. The ledger is
 * process-local: it does not survive a restart, and it counts what the
 * sessions report, not what the providers bill.
 */
export class PoolQuotaLedger {
  private readonly days = new Map<string, LedgerDay>()

  /**
   * Charge one usage block to a pool's current local day.
   * @param poolId - pool whose daily usage grows.
   * @param tokens - token count from {@link usageTokens}.
   * @param now - the clock reading that buckets the charge.
   */
  record(poolId: string, tokens: number, now: Date): void {
    const day = dayKey(now)
    const entry = this.days.get(poolId)
    if (entry === undefined || entry.day !== day) {
      this.days.set(poolId, { day, tokens })
      return
    }
    entry.tokens += tokens
  }

  /**
   * Read one pool's tokens charged on the given day's local date.
   * @param poolId - pool whose usage is read.
   * @param now - the clock reading whose local day is measured.
   * @returns tokens charged today; zero before the first charge of the day.
   */
  used(poolId: string, now: Date): number {
    const entry = this.days.get(poolId)
    return entry !== undefined && entry.day === dayKey(now) ? entry.tokens : 0
  }

  /**
   * Whether one pool has consumed its daily quota.
   * @param pool - pool whose quota is tested.
   * @param now - the clock reading that names the local day.
   * @returns whether today's usage reached the pool's daily quota.
   */
  exhausted(pool: ModelGatewayPool, now: Date): boolean {
    return pool.dailyQuota !== undefined && this.used(pool.id, now) >= pool.dailyQuota
  }
}

/** Sticky-pool action for one prepared step. */
export interface StickyStepOutcome {
  /** Sticky pool id the step's selection forms a binding with, when it forms one. */
  readonly formBinding: string | undefined
  /** Redirect target when a bound step drifts outside its pool; undefined keeps the selection. */
  readonly redirect: CandidateRoute | undefined
}

/**
 * Decide the sticky-pool action for one prepared step. An unbound session
 * whose selection sits in a sticky pool forms the binding on that step; a
 * session bound to a sticky pool that drifts outside redirects to the first
 * in-pool route of its zone chain, or keeps the selection when the chain has
 * no in-pool route (the listener logs that case).
 * @param pools - effective pool table.
 * @param bound - the sticky pool the session is bound to, when any.
 * @param selection - the step's fixed model selection.
 * @param zoneChain - the session's zone failover chain in rank order.
 * @returns the binding to form and the redirect to apply.
 */
export function decideStickyStep(
  pools: readonly ModelGatewayPool[],
  bound: ModelGatewayPool | undefined,
  selection: { readonly provider: string; readonly model: string },
  zoneChain: readonly CandidateRoute[],
): StickyStepOutcome {
  if (bound === undefined) {
    const formed = resolveModelPool(pools, selection.model)
    return {
      formBinding: formed !== undefined && formed.sticky ? formed.id : undefined,
      redirect: undefined,
    }
  }
  if (poolContains(bound, selection.model)) return { formBinding: undefined, redirect: undefined }
  return { formBinding: undefined, redirect: zoneChain.find(route => poolContains(bound, route.model)) }
}

/**
 * Filter a failover chain by sticky binding and daily quota. A session bound
 * to a sticky pool keeps only its pool's routes, and keeps them even when the
 * pool's quota is exhausted (the sticky rule is the conversation's hard
 * boundary); an unbound chain loses every route whose pool is exhausted.
 * @param chain - ranked failover chain.
 * @param pools - effective pool table.
 * @param ledger - the daily usage ledger.
 * @param now - the clock reading that names the local day.
 * @param bound - the sticky pool the session is bound to, when any.
 * @returns the routes the session may advance to.
 */
export function eligibleRoutes(
  chain: readonly CandidateRoute[],
  pools: readonly ModelGatewayPool[],
  ledger: PoolQuotaLedger,
  now: Date,
  bound: ModelGatewayPool | undefined,
): CandidateRoute[] {
  return chain.filter((route) => {
    if (bound !== undefined && !poolContains(bound, route.model)) return false
    const pool = resolveModelPool(pools, route.model)
    if (pool === undefined) return true
    if (bound !== undefined && pool.id === bound.id) return true
    return !ledger.exhausted(pool, now)
  })
}
