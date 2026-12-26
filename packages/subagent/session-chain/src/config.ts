/** Resolved Session Chain configuration. @module */

/** Deployment values resolved once at plugin load. */
export interface ResolvedChainConfig {
  /** Registered `ctx.subagents` provider used for chain children. */
  readonly provider: string
  /** Retries after the first attempt. */
  readonly maxRetries: number
  /** Maximum tasks one chain may hold. */
  readonly maxTasks: number
  /** Maximum chains retained in one manager Session's projection. */
  readonly maxChains: number
  /** Maximum characters substituted into `{{handoff}}`. */
  readonly handoffChars: number
  /** Maximum characters of one child summary. */
  readonly summaryChars: number
}

/** Defaults for every deployment-tunable chain value. */
export const DEFAULT_CHAIN_CONFIG = {
  provider: 'spawn',
  maxRetries: 3,
  maxTasks: 32,
  maxChains: 16,
  handoffChars: 4000,
  summaryChars: 2000,
} as const
