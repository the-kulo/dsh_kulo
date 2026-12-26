/** Typed failures for the Session Chain service. @module */

import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Stable machine-routable failure classes raised by the Session Chain service. */
export type SessionChainErrorCode =
  | 'CHAIN_INVALID_REQUEST'
  | 'CHAIN_NOT_FOUND'
  | 'CHAIN_ALREADY_ACTIVE'
  | 'CHAIN_STATE_CORRUPT'
  | 'CHAIN_UNAVAILABLE'
  | 'CHAIN_DISPOSED'
  | 'CHAIN_LIMIT_EXCEEDED'

/**
 * One failure of the Session Chain service.
 * @param message - concrete, localized failure text.
 * @param code - stable failure class.
 * @param options - optional cause chain.
 */
export class SessionChainError extends HarnessError {
  constructor(message: string, code: SessionChainErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'SessionChainError'
  }
}
