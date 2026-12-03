/** The 即梦 account card's view of one CLI read. */
import type { DreaminaAccountView } from '@deepseek-ai/dsh-dreamina-account/types'

/** Latest 即梦 account read and whether a read is running. */
export interface DreaminaSnapshot {
  /** Latest account view; absent before the first read settles. */
  readonly view: DreaminaAccountView | undefined
  /** Whether a read is running; the Sync control disables itself. */
  readonly busy: boolean
}
