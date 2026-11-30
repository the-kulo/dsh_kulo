/**
 * Quick answers zone plugin, browser half. Registers one
 * `sidebar.workspaces.zone` entry (id `quick-qa`) that renders the zone's
 * accordion, header, and flat session list. Region-wide facts arrive through
 * the parent inject face; the zone owns only its list-view store and the
 * new-conversation action.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
// Type-only: the region's UiWorkspace navigation service and zone SlotMap merge.
import type {} from '@deepseek-ai/dsh-client-ui-zone-shell/client'
// Type-only: pulls the SlotRegistry service merge (ctx.slots).
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-zone-shell/client'
import { QuickQaZone } from './QuickQaZone.tsx'
import { createQuickQaZoneStore } from './stores.ts'

export type { QuickQaZoneInjected, QuickQaZoneProps } from './QuickQaZone.tsx'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'sessions', 'uiWorkspace']

/**
 * Register the quick-answers zone.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  const sessions = ctx.get('sessions') as ISessions
  const uiWorkspace = ctx.get('uiWorkspace') as UiWorkspace
  const viewStore = createQuickQaZoneStore()
  const viewInstance = viewStore.create()
  const view = { ...viewStore, create: () => viewInstance }
  ctx.slots.inject('sidebar.workspaces.zone', () => ctx.slots.register(
    {
      name: 'sidebar.workspaces.zone',
      id: 'quick-qa',
      order: 100,
      locale: 'sessionList',
      store: view,
      inject: () => ({
        startSession: () => {
          void sessions.create({ quick: true, zone: 'quick-qa' }).then(
            sessionId => { uiWorkspace.openSession(sessionId) },
            (reason: unknown) => {
              console.warn('quick-qa session creation failed:', reason)
            },
          )
        },
      }),
    },
    QuickQaZone,
  ))
}
