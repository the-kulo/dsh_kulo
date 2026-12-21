/**
 * Cross-Session provider token usage, folded by a Host session projection and
 * served to the Settings dashboard over the `usageDashboard` Remote namespace.
 *
 * A dashboard read enumerates the live-preferred corpus with
 * `ctx.sessionQuery.listSessions()` and reads one `ctx.sessionQuery.observeSession()`
 * projection cut per Session. Usage is folded by the `usageDashboardTokenUsage` projection, so
 * the persisted projection cache restores a Session's fold without replaying its
 * log and a read only pays for Sessions whose log moved.
 *
 * @module @deepseek-ai/dsh-client-ui-settings-usage
 */

import { Context, Service } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { SessionRecord } from '@deepseek-ai/dsh-session-query'
import { foldedUsageRows, tokenUsageDefinition, tokenUsageState, TOKEN_USAGE_KEY } from './cache.ts'
import { summarizeUsage } from './usage.ts'
import type { TokenUsageFold } from './cache.ts'
import type { UsageBucketSummary, UsageSummary, UsageSummaryRequest } from './types.ts'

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
  static inject = ['sessionQuery', 'sessionProjections', 'sessions']

  /** @param ctx - Host context carrying the Session corpus and projection registry. */
  constructor(ctx: Context) {
    super(ctx, 'usageDashboard', { namespace: 'usageDashboard' })
  }

  /** Register the usage fold for this service's lifetime. */
  protected async [Service.init](): Promise<void> {
    await this.ctx.sessionProjections.register(tokenUsageDefinition)
  }

  /**
   * Aggregate actual provider usage across stored parent and delegated Sessions.
   * @param request - inclusive Shanghai-calendar date range; omitted bounds include all available history.
   * @returns daily provider/model token totals without cost estimates.
   */
  @Remote
  async summary(request: UsageSummaryRequest): Promise<UsageSummary> {
    const sessions: readonly SessionRecord[] = await this.ctx.sessionQuery.listSessions()
    const folds: TokenUsageFold[] = []
    const outcome = { incomplete: false }
    await mapLimited(OBSERVE_CONCURRENCY, sessions, async (session) => {
      try {
        await this.collect(session, folds, outcome)
      } catch (error: unknown) {
        // A Session this read cannot open or fold is reported as omitted usage
        // rather than failing the whole dashboard.
        this.ctx.logger.warn(`usage dashboard: session "${session.header.id}" was not counted: ${String(error)}`)
        outcome.incomplete = true
      }
    })
    const rows: UsageBucketSummary[] = foldedUsageRows(folds)
    return summarizeUsage(rows, request.from, request.to, outcome.incomplete)
  }

  /**
   * Read one Session's folded usage and append its rows.
   * @param session - corpus record enumerating the Session.
   * @param folds - collected folds, appended to on return.
   * @param outcome - shared omission flag, set when the fold dropped usage.
   * @returns after this Session's observation is disposed.
   * @throws when the Session cannot be observed or its state fails validation.
   */
  private async collect(
    session: SessionRecord,
    folds: TokenUsageFold[],
    outcome: { incomplete: boolean },
  ): Promise<void> {
    using observation = await this.ctx.sessionQuery.observeSession(session.header.id, { projectionMode: 'all' })
    const entry = observation.data.getState(TOKEN_USAGE_KEY)
    if (entry === undefined) throw new Error('token usage projection is not registered')
    if (entry.error !== undefined) throw entry.error
    const fold = tokenUsageState.parse(entry.value)
    if (fold.incomplete) outcome.incomplete = true
    folds.push(fold)
  }
}

export default UsageDashboard
