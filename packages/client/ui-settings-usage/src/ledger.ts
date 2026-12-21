/** Discardable cross-Session cache of each Session's latest usage fold. */

import { defineDomain } from '@deepseek-ai/dsh-storage-domain'
import type { SessionHeader } from '@deepseek-ai/dsh-session'
import { z } from 'zod'
import { tokenUsageState } from './cache.ts'

const ledgerEntrySchema = z.object({
  /** Persisted log revision represented by {@link fold}; blank while the Session is live. */
  revision: z.string(),
  /** Session lifecycle that owned the folded log. */
  lifecycle: z.string().min(1),
  /** Latest complete usage fold for this Session. */
  fold: tokenUsageState,
}).strict()

/** One cached Session usage contribution. */
export type UsageLedgerEntry = z.infer<typeof ledgerEntrySchema>

const ledgerStateSchema = z.object({
  /** Latest contributed usage fold by Session id. */
  sessions: z.record(z.string(), ledgerEntrySchema),
}).strict()

/** All cached Session contributions, saved as one state document. */
export type UsageLedgerState = z.infer<typeof ledgerStateSchema>

const initialLedgerState: UsageLedgerState = { sessions: {} }

/**
 * Per-Session usage folds. This is a discardable read cache, not an authority:
 * a missing, stale, or discarded entry is rebuilt from the Session projection.
 */
export const usageLedgerDomain = defineDomain({
  name: 'usage_dashboard',
  version: 1,
  invalidRecords: 'backup-and-skip',
  global: { schema: ledgerStateSchema, initial: initialLedgerState },
  tables: {},
})

/**
 * Identify one persisted Session lifecycle; a recreated Session must not reuse another log's cached fold.
 * @param header - Session header from the live-preferred corpus listing.
 * @returns Stable text identifying the header fields that scope this cached cache entry.
 */
export function usageLifecycle(header: SessionHeader): string {
  return JSON.stringify([header.version, header.createdAt, header.cwd ?? null, header.isSeeded])
}
