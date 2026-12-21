/**
 * Workspace zone plugin, browser half. Registers the workspace
 * `sidebar.workspaces.zone` entry (accordion, grouped/flat list, search,
 * workspace dialogs, add/pick flow) and the conversation empty-state
 * `conversation.hero.workspace` picker. It owns the workspace viewing store and
 * exposes it to the region through `ctx.uiWorkspaceView` for the pin-order and
 * archive-filter hops.
 */
import { Service, type Context } from '@deepseek-ai/cordis'
import type { RemoteHostFacts } from '@deepseek-ai/dsh-api-remotes/client'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-zone-shell/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-zone-shell/client'
// Type-only: pulls the SlotRegistry service merge (ctx.slots).
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { WorkspaceZone } from './WorkspaceZone.tsx'
import { WorkspacePicker } from './WorkspacePicker.tsx'
import { createWorkspaceViewStore } from './stores.ts'
import type { UiWorkspaceViewService, WorkspacePickerInjected, WorkspaceZoneInjected } from './contract/slots.ts'
import type { ArchiveToastInjected } from './contract/toast.ts'
import { ArchiveToastEntry } from './toast/ArchiveToastEntry.tsx'

export type { WorkspaceZoneInjected, WorkspaceZoneProps, WorkspacePickerInjected, WorkspacePickerProps } from './contract/slots.ts'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'sessions', 'workspaces', 'uiWorkspace', 'shortcuts', 'remote']

/** Provides the workspace viewing store to the region's pin/toast hops. */
class UiWorkspaceViewProvider extends Service implements UiWorkspaceViewService {
  constructor(ctx: Context, readonly actions: UiWorkspaceViewService['actions'], readonly instance: UiWorkspaceViewService['instance']) {
    super(ctx, 'uiWorkspaceView')
  }
}

/**
 * Register the workspace zone and the empty-state picker.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  const sessions = ctx.get('sessions') as ISessions
  const workspaces = ctx.get('workspaces') as IWorkspaces
  const uiWorkspace = ctx.get('uiWorkspace') as UiWorkspace
  const viewStore = createWorkspaceViewStore()
  const viewInstance = viewStore.create()
  const view = { ...viewStore, create: () => viewInstance }
  new UiWorkspaceViewProvider(ctx, viewInstance.actions, viewInstance)
  const hostInfo: HostObservable<RemoteHostFacts> = {
    getSnapshot: () => ctx.remote.$host,
    subscribe: listener => ctx.on('connection/reset', listener),
  }
  const pickerFlowSource: HostObservable<boolean> = {
    getSnapshot: () => ctx.slots.entries('conversation.hero.workspace.directoryFlow').length > 0,
    subscribe: listener => ctx.slots.subscribe('conversation.hero.workspace.directoryFlow', listener),
  }
  const zoneInjected = (): WorkspaceZoneInjected => ({
    hooks: { hostInfo, shortcuts: ctx.shortcuts.catalog },
    startSession: (workspaceId, options) => { uiWorkspace.startSession(workspaceId, options) },
    renameWorkspace: async (workspaceId, title) => { await workspaces.rename(workspaceId, title) },
    deleteWorkspace: async (workspaceId) => {
      const sessionIds = workspaces.list.getSnapshot().items
        .find(item => item.workspaceId === workspaceId)?.sessionIds ?? []
      for (const sessionId of sessionIds) {
        await sessions.delete(sessionId)
      }
      await workspaces.delete(workspaceId)
    },
    insertWorkspaceBefore: async (workspaceId, beforeWorkspaceId) => {
      await workspaces.insertBefore(workspaceId, beforeWorkspaceId)
    },
    createWorkspace: input => workspaces.create(input),
  })
  const pickerInjected = (): WorkspacePickerInjected => ({
    createWorkspace: input => workspaces.create(input),
    hooks: { directoryFlow: pickerFlowSource },
  })
  const archiveToastInjected = (): ArchiveToastInjected => ({
    display: (notice, t, dismiss) => ({
      text: t(notice.kind === 'archived' ? 'toast.archived' : 'toast.stoppedAndArchived'),
      tone: 'success',
      holdMs: 6000,
      actions: [{
        label: t('toast.archivedUndo'),
        onClick: () => { dismiss(); void uiWorkspace.unarchiveSession(notice.sessionId) },
      }],
    }),
    filterAction: (t, dismiss) => ({
      prefix: t('toast.archivedOr'),
      label: t('toast.archivedFilter'),
      onClick: () => { dismiss(); viewInstance.actions.setArchivedFilter('show') },
    }),
  })
  ctx.slots.inject('workspace.toast', function* () {
    yield ctx.slots.register({ name: 'workspace.toast', key: 'archived', locale: 'sessionList', store: view, inject: archiveToastInjected }, ArchiveToastEntry)
    yield ctx.slots.register({ name: 'workspace.toast', key: 'stoppedAndArchived', locale: 'sessionList', store: view, inject: archiveToastInjected }, ArchiveToastEntry)
  })
  ctx.slots.inject('sidebar.workspaces.zone', () => ctx.slots.register(
    {
      name: 'sidebar.workspaces.zone',
      id: 'workspace',
      order: 200,
      store: view,
      inject: zoneInjected,
      locale: 'sessionList',
    },
    WorkspaceZone,
  ))
  ctx.slots.inject('conversation.hero.workspace', () => ctx.slots.register(
    {
      name: 'conversation.hero.workspace',
      children: { 'conversation.hero.workspace.directoryFlow': { kind: 'single', scope: 'root' } },
      inject: pickerInjected,
      locale: 'sessionList',
    },
    WorkspacePicker,
  ))
}
