/** Serialized chain transactions over the exact manager Session log. @module */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionEventInput, SessionId } from '@deepseek-ai/dsh-session'
import { SessionChainError } from './error.ts'

/**
 * Owns per-manager transaction order and committed chain event publication.
 */
export class ChainJournal {
  private readonly tails = new Map<SessionId, Promise<void>>()

  /**
   * @param ctx - Chain service context with the injected Session service.
   */
  constructor(private readonly ctx: Context) {}

  /**
   * Serialize one manager Session's asynchronous mutation operation.
   * @param sessionId - manager Session identity selecting the transaction queue.
   * @param operation - complete read-check-append operation.
   * @returns the operation result.
   */
  async transact<T>(sessionId: SessionId, operation: () => Promise<T>): Promise<T> {
    const prior = this.tails.get(sessionId) ?? Promise.resolve()
    const run = prior.then(operation, operation)
    const tail = run.then(() => undefined, () => undefined)
    this.tails.set(sessionId, tail)
    try {
      return await run
    } finally {
      if (this.tails.get(sessionId) === tail) this.tails.delete(sessionId)
    }
  }

  /**
   * Append and flush chain events to one live manager Session.
   * @param manager - exact live manager Agent.
   * @param inputs - events to append in commit order.
   * @throws {SessionChainError} `CHAIN_UNAVAILABLE` after append when flush fails or has no listener.
   */
  async appendAndFlush(manager: Agent, inputs: readonly SessionEventInput[]): Promise<void> {
    if (inputs.length === 0) return
    manager.session.append(inputs)
    let participated: boolean
    try {
      participated = await this.ctx.sessions.flush(manager.session)
    } catch (error: unknown) {
      throw new SessionChainError(
        'chain events are visible, but persistence was not confirmed; read the chain before retrying',
        'CHAIN_UNAVAILABLE',
        { cause: error },
      )
    }
    if (!participated) {
      throw new SessionChainError(
        'chain events are visible, but no durability listener participated; read the chain before retrying',
        'CHAIN_UNAVAILABLE',
      )
    }
  }
}
