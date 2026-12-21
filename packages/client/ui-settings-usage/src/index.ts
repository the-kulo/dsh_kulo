/**
 * Cross-Session provider token usage, folded by a Host session projection and
 * served to the Settings dashboard over the `usageDashboard` Remote namespace.
 *
 * A dashboard read enumerates the live-preferred corpus with
 * `ctx.sessionQuery.listSessions()` and reuses the stored complete fold for every
 * unchanged cold Session. It observes only new Sessions, live Sessions, and
 * Sessions whose persisted revision moved, reading only the
 * `usageDashboardTokenUsage` projection on demand. The durable per-Session cache
 * is discardable: missing entries are rebuilt from the Session log.
 *
 * @module @deepseek-ai/dsh-client-ui-settings-usage
 */

import { Context, Service } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { SessionRecord } from '@deepseek-ai/dsh-session-query'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { foldedUsageRows, tokenUsageDefinition, tokenUsageState, TOKEN_USAGE_KEY } from './cache.ts'
import {
  usageLedgerDomain, usageLifecycle, type UsageLedgerEntry,
} from './ledger.ts'
import { summarizeUsage } from './usage.ts'
import type { TokenUsageFold } from './cache.ts'
import type { UsageSummary, UsageSummaryRequest } from './types.ts'

export type * from './types.ts'

/**
 * Sessions observed concurrently per dashboard read. Each observation opens and
 * folds one stored log on a cache miss, so a bounded fan-out keeps a cold read
 * to a fraction of its serial time without saturating the disk.
 */
const OBSERVE_CONCURRENCY = 8

/**
 * Run `task` over `items` with at most `limit` in flight, preserving input
 * order only for the dispatch cursor; every item runs exactly once.
 * @param limit - maximum concurrent tasks.
 * @param items - work to distribute.
 * @param task - one item's async work.
 */
async function mapLimited<T>(
  limit: number,
  items: readonly T[],
  task: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor]
      cursor += 1
      if (item !== undefined) await task(item)
    }
  })
  await Promise.all(workers)
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host owner of cross-Session token usage summaries. */
    usageDashboard: UsageDashboard
  }
}

/** Host service backing the generated `usageDashboard` Remote namespace. */
export class UsageDashboard extends TypertRemoteService {
  static inject = ['sessionQuery', 'sessionProjections', 'sessions', 'storageDomain']

  private domain: Domain<typeof usageLedgerDomain> | undefined
  private pending: Promise<{ readonly folds: TokenUsageFold[]; readonly incomplete: boolean }> | undefined

  /** @param ctx - Host context carrying the Session corpus and projection registry. */
  constructor(ctx: Context) {
    super(ctx, 'usageDashboard', { namespace: 'usageDashboard' })
  }

  /** Register the usage fold for this service's lifetime. */
  protected async [Service.init](): Promise<void> {
    await this.ctx.sessionProjections.register(tokenUsageDefinition)
    const domain = await this.ctx.storageDomain.open(usageLedgerDomain)
    this.domain = domain
    this.ctx.effect(() => () => domain.close(), 'usageDashboard.ledger')
  }

  /**
   * Aggregate actual provider usage across stored parent and delegated Sessions.
   * @param request - inclusive Shanghai-calendar date range; omitted bounds include all available history.
   * @returns daily provider/model token totals without cost estimates.
   */
  @Remote
  async summary(request: UsageSummaryRequest): Promise<UsageSummary> {
    const pending = this.pending ?? (this.pending = this.readUsage())
    try {
      const outcome = await pending
      return summarizeUsage(foldedUsageRows(outcome.folds), request.from, request.to, outcome.incomplete)
    } finally {
      if (this.pending === pending) this.pending = undefined
    }
  }

  /**
   * Build the latest complete per-Session folds from the listing and the durable cache.
   * @returns Folds for the currently listed Sessions and whether any usage was omitted.
   * @throws when the Session listing or ledger cannot be read.
   */
  private async readUsage(): Promise<{ readonly folds: TokenUsageFold[]; readonly incomplete: boolean }> {
    const sessions: readonly SessionRecord[] = await this.ctx.sessionQuery.listSessions()
    const domain = this.domain
    if (domain === undefined) throw new Error('usage dashboard ledger is not initialized')
    const ledger = domain.global.get().sessions
    const updates = new Map<SessionId, UsageLedgerEntry>()
    const folds: TokenUsageFold[] = []
    const outcome = { incomplete: false }
    await mapLimited(OBSERVE_CONCURRENCY, sessions, async (session) => {
      try {
        await this.collect(session, ledger, updates, folds, outcome)
      } catch (error: unknown) {
        // A Session this read cannot open or fold is reported as omitted usage
        // rather than failing the whole dashboard.
        this.ctx.logger.warn(`usage dashboard: session "${session.header.id}" was not counted: ${String(error)}`)
        outcome.incomplete = true
      }
    })
    const next: Record<string, UsageLedgerEntry> = {}
    let changed = Object.keys(ledger).length !== sessions.length
    for (const session of sessions) {
      const id = session.header.id
      const entry = updates.get(id) ?? ledger[id]
      if (entry !== undefined) next[id] = entry
    }
    if (updates.size > 0) changed = true
    if (changed) await domain.global.set({ sessions: next })
    return { folds, incomplete: outcome.incomplete }
  }

  /**
   * Reuse one unchanged cold Session's cached fold or recompute it from the Session projection.
   * @param session - corpus record enumerating the Session.
   * @param ledger - cached contributions from the previous read.
   * @param updates - changed contributions to persist after this read.
   * @param folds - collected folds, appended to on return.
   * @param outcome - shared omission flag, set when the fold dropped usage.
   * @returns after this Session's observation is disposed.
   * @throws when the Session cannot be observed or its state fails validation.
   */
  private async collect(
    session: SessionRecord,
    ledger: Readonly<Record<string, UsageLedgerEntry>>,
    updates: Map<SessionId, UsageLedgerEntry>,
    folds: TokenUsageFold[],
    outcome: { incomplete: boolean },
  ): Promise<void> {
    const id = session.header.id
    const lifecycle = usageLifecycle(session.header)
    const cached = ledger[id]
    if (!session.live && cached !== undefined && cached.lifecycle === lifecycle
      && session.revision !== undefined && cached.revision === session.revision) {
      if (cached.fold.incomplete) outcome.incomplete = true
      folds.push(cached.fold)
      return
    }
    using observation = await this.ctx.sessionQuery.observeSession(session.header.id, { projectionMode: 'none' })
    const entry = observation.data.getState(TOKEN_USAGE_KEY)
    if (entry === undefined) throw new Error('token usage projection is not registered')
    if (entry.error !== undefined) throw new Error('token usage projection failed', { cause: entry.error })
    const fold = tokenUsageState.parse(entry.value)
    const revision = observation.source === 'live' ? '' : observation.revision ?? ''
    if (cached === undefined || cached.lifecycle !== lifecycle || cached.revision !== revision
      || JSON.stringify(cached.fold) !== JSON.stringify(fold)) {
      updates.set(id, { lifecycle, revision, fold })
    }
    if (fold.incomplete) outcome.incomplete = true
    folds.push(fold)
  }
}

export default UsageDashboard
