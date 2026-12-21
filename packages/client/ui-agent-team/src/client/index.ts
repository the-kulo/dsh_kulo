/** Browser entry registering the task-board activity source, controls, and history tab. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { registerAgentTeamUi } from './mount.ts'

export { inject } from './mount.ts'
export type { TeamKey } from './locales.ts'
export type { TeamHistoryViewProps } from './TeamHistoryView.tsx'

/**
 * Register the task-board locale dictionaries, team-mode controls, shared-tasks activity source, and history tab on
 * the Client Context.
 * @param ctx - Client Context with the declared `inject` services available.
 */
export function apply(ctx: ClientContext): void {
  registerAgentTeamUi(ctx)
}
