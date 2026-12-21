/**
 * ui-zone-workspace contracts. The workspace zone owns the workspace body
 * (grouped/flat list, search, workspace dialogs, add/pick flow), the workspace
 * viewing store, and the conversation empty-state workspace picker. Region-wide
 * facts arrive through the `sidebar.workspaces.zone` parent inject face; the
 * workspace zone's own inject carries the workspace Host actions.
 */
import type {
  HostObservable, PropsHooks, PropsLocale, PropsRenderSlots, PropsRuntime, PropsStore,
} from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: the Session root standard-hook merge and the region's slot merges.
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
// Type-only: the shared common vocabulary in the `t` seat.
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-zone-shell/client'
import type { RemoteHostFacts } from '@deepseek-ai/dsh-api-remotes/client'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { StartSessionOptions, UiWorkspace } from '@deepseek-ai/dsh-client-ui-zone-shell/client'
import type { DirectoryFlowOwnerProps, DirectoryFlowSlotName, ZoneOwnerProps } from '@deepseek-ai/dsh-client-ui-zone-shell/client'
import type { createWorkspaceViewStore } from '../stores.ts'

/** Workspace-zone injected share (the register inject factory). */
export type WorkspaceZoneInjected = {
  hooks: {
    /** Fixed Host facts; select the field the surface needs (`info => info.home`). */
    hostInfo: HostObservable<RemoteHostFacts>
    /** Shortcut catalog. */
    shortcuts: HostObservable<readonly ShortcutCatalogEntry[]>
  }
  /**
   * Create a fresh Session, or preserve a reusable blank with explicit draft options.
   * Without an explicit Workspace, inherit the current Session Workspace,
   * then the recent Workspace, or clear into the New Session view.
   */
  startSession: (workspaceId?: WorkspaceId, options?: StartSessionOptions) => void
  /** Rename a Host Workspace (rejects on name conflict; resolves on durability). */
  renameWorkspace: (workspaceId: WorkspaceId, title: string) => Promise<void>
  /** Delete a Host Workspace together with its listed Sessions; the directory itself remains. */
  deleteWorkspace: (workspaceId: WorkspaceId) => Promise<void>
  /**
   * Reorder a Workspace in the durable registry display order.
   * Omitted anchor appends to the end.
   */
  insertWorkspaceBefore: (workspaceId: WorkspaceId, beforeWorkspaceId?: WorkspaceId) => Promise<void>
  /** Adopt a picked host directory as a real Workspace before targeting a Session. */
  createWorkspace: (input: { path: string }) => Promise<WorkspaceView>
}

/** The workspace viewing store handle. */
export type WorkspaceViewStoreHandle = ReturnType<typeof createWorkspaceViewStore>

/** Full workspace-zone props: zone owner share + viewing store + injected actions + locale. */
export type WorkspaceZoneProps =
  PropsRuntime<'sidebar.workspaces.zone'>
  & PropsStore<WorkspaceViewStoreHandle>
  & Omit<WorkspaceZoneInjected, 'hooks'>
  & PropsHooks<WorkspaceZoneInjected['hooks']>
  & PropsLocale<'sessionList'>

/** Picker-private injected share. */
export type WorkspacePickerInjected = {
  hooks: {
    /** True while the picker's directory-flow hole is occupied. */
    directoryFlow: HostObservable<boolean>
  }
  /** Adopt a picked host directory as a real Workspace before targeting a Session. */
  createWorkspace: (input: { path: string }) => Promise<WorkspaceView>
}

/** Full picker props: the owner share plus the creation callback and the locale seat. */
export type WorkspacePickerProps =
  PropsRuntime<'conversation.hero.workspace'>
  & PropsRenderSlots<'conversation.hero.workspace.directoryFlow'>
  & Omit<WorkspacePickerInjected, 'hooks'>
  & PropsHooks<WorkspacePickerInjected['hooks']>
  & PropsLocale<'sessionList'>

/** The region's workspace view-store service, provided by this plugin. */
export interface UiWorkspaceViewService {
  /** The store's write set (pin order, archived filter, grouping, orders). */
  actions: ReturnType<ReturnType<typeof createWorkspaceViewStore>['create']>['actions']
  /** The store instance's read side. */
  instance: ReturnType<ReturnType<typeof createWorkspaceViewStore>['create']>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The workspace zone's viewing store, consumed by the region's pin/toast hops. */
    uiWorkspaceView: UiWorkspaceViewService
  }
}

export type { DirectoryFlowOwnerProps, DirectoryFlowSlotName, ZoneOwnerProps }
export type { UiWorkspace }
