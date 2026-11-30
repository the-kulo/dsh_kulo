/**
 * Secure zone plugin, browser half. Registers one `sidebar.workspaces.zone`
 * entry (id `secure`) that renders the folder-grouped list, the add-folder
 * flow, and the zone's new-conversation action. Region-wide facts arrive
 * through the parent inject face; the zone owns its list-view store and the
 * creation hop.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-zone-shell/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-zone-shell/client'
// Type-only: pulls the SlotRegistry service merge (ctx.slots).
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { SecureZone } from './SecureZone.tsx'
import { createSecureZoneStore } from './stores.ts'

export type { SecureZoneInjected, SecureZoneProps } from './SecureZone.tsx'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'uiWorkspace']

/**
 * Register the secure zone.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  const uiWorkspace = ctx.get('uiWorkspace') as UiWorkspace
  const viewStore = createSecureZoneStore()
  const viewInstance = viewStore.create()
  const view = { ...viewStore, create: () => viewInstance }
  ctx.slots.inject('sidebar.workspaces.zone', () => ctx.slots.register(
    {
      name: 'sidebar.workspaces.zone',
      id: 'secure',
      order: 300,
      locale: 'sessionList',
      store: view,
      inject: () => ({
        startSession: (cwd?: string) => {
          if (cwd !== undefined) uiWorkspace.startSecureSession(cwd)
          else uiWorkspace.startZoneSession('secure')
        },
      }),
    },
    SecureZone,
  ))
}
