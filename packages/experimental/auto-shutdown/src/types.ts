/**
 * Resolved auto-shutdown configuration after Loader defaults.
 * @module @deepseek-ai/dsh-experimental-auto-shutdown/types
 */

/** Configuration the watcher runs on; every field is already defaulted. */
export interface ResolvedConfig {
  readonly armed: boolean
  readonly idleMs: number
  readonly graceSeconds: number
  readonly dryRun: boolean
  readonly requireWork: boolean
  readonly command: string[] | undefined
}
