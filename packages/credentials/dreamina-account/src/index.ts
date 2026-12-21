/**
 * 即梦 account reader for the Harness Settings page.
 *
 * The package is the Service Provider for one account source: it shells out to
 * the user's local `dreamina-canvas` CLI, which owns 即梦 authorization, and
 * projects the signed-in account's display name, membership, and credit balance
 * into a Client-safe view. It stores nothing, so a missing CLI or an expired
 * CLI session surfaces as an `unavailable` view instead of a Harness credential.
 *
 * @module @deepseek-ai/dsh-dreamina-account
 */

import { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { queryDreaminaAccount, queryDreaminaModel } from './cli.ts'
import type { DreaminaAccountView, DreaminaModelResolution } from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Signed-in 即梦 account and credit balance read through the local CLI. */
    dreaminaAccount: DreaminaAccountService
  }
}

/** CLI lookup and read deadlines. */
export interface Config {
  /** Read the signed-in account; false keeps the service mounted and reports `disabled`. */
  enabled?: boolean
  /** Executable and leading arguments; a bare name resolves through the subprocess PATH, then the per-user directory. */
  command?: string[]
  /** Deadline for one account read, including process startup. */
  timeoutMs?: number
}

/** Validated CLI lookup and read deadlines. */
export const Config = Schema.object({
  enabled: Schema.boolean().default(true),
  command: Schema.array(Schema.string().min(1)).min(1).default(['dreamina-canvas']),
  timeoutMs: Schema.number().min(1).max(MAX_TIMER_DELAY_MS).default(15_000),
})

/** Reads the signed-in 即梦 account through the local `dreamina-canvas` CLI. */
export class DreaminaAccountService extends TypertRemoteService {
  static inject = ['subprocess']
  static Config = Config

  private readonly enabled: boolean
  private readonly command: readonly string[]
  private readonly timeoutMs: number

  /** @param ctx - Host carrying the subprocess runtime. @param config - CLI lookup and deadlines. */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'dreaminaAccount', { namespace: 'dreaminaAccount' })
    const resolved = Config(config)
    this.enabled = resolved.enabled
    this.command = resolved.command
    this.timeoutMs = resolved.timeoutMs
  }

  /**
   * Read the signed-in account once.
   * @returns the account snapshot, or an `unavailable` view naming why not.
   */
  @Remote
  async getAccount(): Promise<DreaminaAccountView> {
    if (!this.enabled) return { status: 'unavailable', reason: 'disabled', message: null }
    return queryDreaminaAccount(this.ctx, { command: this.command, timeoutMs: this.timeoutMs })
  }

  /**
   * Resolve one generation model id against the live catalog.
   * @param id - canonical model id or catalog alias.
   * @returns the resolution; `unavailable` names why the catalog could not be read.
   */
  async resolveModel(id: string): Promise<DreaminaModelResolution> {
    if (!this.enabled) return { status: 'unavailable', reason: 'disabled', message: null }
    return queryDreaminaModel(this.ctx, { command: this.command, timeoutMs: this.timeoutMs }, id)
  }
}

export default DreaminaAccountService
