/** ui-zone-shell (region shell) contracts. The package owns:
 *
 * - `ZoneRegion`, which fills the sidebar shell's `sidebar.workspaces` hole.
 *   It declares the `sidebar.workspaces.zone` list, the shared Session row
 *   slots, and the region directory-flow hole, and supplies every zone entry
 *   with the region-wide facts through the zone slot's parent inject face.
 * - The shipped Session row actions, dialogs, and notice, registered into the
 *   row slots and `shell.overlay`.
 *
 * Each zone plugin registers its own `sidebar.workspaces.zone` entry; the
 * workspace zone additionally owns the conversation empty-state picker.
 *
 * The zone entries declare a **directory-flow hole** (`single` kind): the slot
 * a composed picker package's client half fills with its picking interaction —
 * a renderless native-chooser driver or an in-app browsing dialog. The region
 * owns the hole; each zone owns its trigger and adoption semantics.
 *
 * The region also declares `list` seats per Session row
 * (`sidebar.session.row.leading`, `sidebar.session.row.trailing`, and
 * `sidebar.session.row.hover`) for ambient row decorations. They receive only
 * the row's Session identity; a Session binding would activate and retain
 * every listed Session.
 */import type {
  HostObservable, InjectFace, PropsHooks, PropsLocale, PropsRenderSlots, PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pull the owner SlotMap merges into programs that resolve the
// runtime shares below.
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: the Session row slots are declared by ui-session-list.
import type {} from '@deepseek-ai/dsh-client-ui-session-list'
import type { SessionSearchResultItem } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionActivity } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceShortcutState } from '../shortcuts.ts'
import type { SecureDirsState } from '../secure-dirs.ts'
import type {} from './toast.ts'
import type { ZoneId } from '../active-zone.ts'

/**
 * Owner share of the directory-flow holes: the complete conversation between
 * the trigger surface and the picking interaction. The occupant reads `open`
 * to run/render its interaction and reports exactly one outcome per open.
 */
export interface DirectoryFlowOwnerProps {
  /** True while a picking interaction is requested; flipping back to false withdraws the request. */
  open: boolean
  /** True while the owner adopts a picked path (`createWorkspace` in flight); occupants disable their commit affordances. */
  busy: boolean
  /** The operator picked a directory (absolute host path); the owner adopts it. */
  onPicked: (path: string) => void
  /** The operator dismissed the interaction; the owner just closes the flow. */
  onCancel: () => void
  /** The interaction itself failed (chooser missing, listing denied); the owner shows its error surface. */
  onError: (message: string) => void
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** Directory-flow hole under the conversation empty-state picker (declared by the WorkspacePicker entry). */
    'conversation.hero.workspace.directoryFlow': { kind: 'single'; scope: 'root'; owner: DirectoryFlowOwnerProps }
    /** Directory-flow hole under the sidebar region (declared by the region entry). */
    'sidebar.workspaces.directoryFlow': { kind: 'single'; scope: 'root'; owner: DirectoryFlowOwnerProps }
    /**
     * One sidebar session zone (workspace, quick answers, secure zone), in
     * ascending `order`. Declared by this package's region entry; each zone
     * registers one entry and renders its own accordion and body.
     */
    'sidebar.workspaces.zone': {
      kind: 'list'
      scope: 'root'
      owner: ZoneOwnerProps
      inject: ZoneParentInject
    }
  }
}

/** Owner share of the zone list: the region's column state plus the delegated region render slot. */
export interface ZoneOwnerProps {
  /** Shell fold-state output: wide renders the accordion, rail the icon button. */
  wide: boolean
  /** Rail icons request expansion; the zone rides the wide flip. */
  expandSidebar: () => void
  /**
   * The region's declared render slot, narrowed to the row seats and the
   * directory-flow hole. Delegation is plain props passing; the authorizing
   * identity stays the region entry.
   */
  renderSlot: ZoneRegionRenderSlot
}

/** The region render slot as handed to one zone entry. */
export type ZoneRegionRenderSlot = PropsRenderSlots<
  | 'sidebar.workspaces.zone'
  | 'sidebar.workspaces.session.menu.item'
  | 'sidebar.workspaces.session.row.action'
  | 'sidebar.session.row.leading'
  | 'sidebar.session.row.trailing'
  | 'sidebar.session.row.hover'
  | 'sidebar.workspaces.directoryFlow'
>['renderSlot']

/** Parent-supplied share every zone entry receives. */
export interface ZoneParentInject {
  hooks: {
    /** The one expanded zone; a zone compares it with its own id. */
    activeZone: HostObservable<ZoneId | undefined>
    /** True while the region's directory-flow hole is occupied. */
    directoryFlow: HostObservable<boolean>
    /** Workspace add/search shortcut state owned by the region. */
    workspaceShortcuts: HostObservable<WorkspaceShortcutState>
    /** Live additional secure-zone directories, in registration order. */
    secureDirs: HostObservable<SecureDirsState>
  }
  /** Expand one zone, folding the other two; undefined collapses every zone. */
  setActiveZone: (zone: ZoneId | undefined) => void
  /** Request the workspace directory picker. */
  requestAddWorkspace: () => void
  /** Consume the directory-picker opening request. */
  closeAddWorkspace: () => void
  /** Publish directory interaction occupancy for command availability. */
  setDirectoryBusy: (busy: boolean) => void
  /** Open the workspace search and focus its input. */
  requestSearch: () => void
  /** Register a picked directory as an additional secure-zone root for the running Host. */
  registerSecureDir: (path: string) => Promise<unknown>
  /** Withdraw one additional secure-zone directory from the running Host. */
  removeSecureDir: (path: string) => Promise<unknown>
  /** Move one additional secure-zone directory beside another in the running Host. */
  reorderSecureDir: (path: string, beforePath?: string) => Promise<unknown>
  /** Open a real Session. */
  open: (sessionId: SessionId) => void
  /** Remove a Session from the registry-global archived set (the search results' restore button). */
  unarchiveSession: (sessionId: SessionId) => Promise<void>
  /** Open the Session rename dialog (a row title double-click); the rename action entry raises the same request. */
  requestSessionRename: (sessionId: SessionId, currentTitle: string) => void
  /** Tell the user an archived row cannot be opened (a click on it). */
  notifyArchivedNotOpenable: () => void
  /**
   * Search current visible conversation messages. The Host fixes the result
   * bound; `hasMore` means the query needs narrowing.
   */
  searchSessions: (
    query: string,
    signal: AbortSignal,
  ) => Promise<{ items: readonly SessionSearchResultItem[]; hasMore: boolean }>
  /** Maximum number of merged rows rendered for one search. */
  searchResultLimit: number
}

/** The two directory-flow holes; a flow package's client half registers its one component into both. */
export type DirectoryFlowSlotName =
  | 'conversation.hero.workspace.directoryFlow'
  | 'sidebar.workspaces.directoryFlow'

/** Props of one shipped row-menu entry: owner share + locale seat + the entry's own injected share. */
export type SessionMenuItemProps<Injected extends object = object> =
  PropsRuntime<'sidebar.workspaces.session.menu.item'>
  & PropsLocale<'sessionList'>
  & InjectFace<Injected>

/** Props of one shipped row hover button: owner share + locale seat + the entry's own injected share. */
export type SessionRowActionProps<Injected extends object = object> =
  PropsRuntime<'sidebar.workspaces.session.row.action'>
  & PropsLocale<'sessionList'>
  & InjectFace<Injected>

/** One transient Workspace notice rendered by the overlay toast entry. */
export type RowToast =
  | { kind: 'archived'; sessionId: SessionId }
  | { kind: 'stoppedAndArchived'; sessionId: SessionId }
  | { kind: 'sessionDeleted'; sessionId: SessionId }
  | { kind: 'sessionIdCopied' }
  | { kind: 'sessionIdCopyFailed' }
  | { kind: 'pinFailed' }
  | { kind: 'unpinFailed' }
  | { kind: 'archivedNotOpenable' }
  | { kind: 'secureDirAdded' }
  | { kind: 'secureDirFailed' }
  | { kind: 'secureDirRemoved' }
  | { kind: 'secureDirRemoveFailed' }
  | { kind: 'defaultWorkspaceFailed' }
  | { kind: 'forkRequiresOpen'; sessionId: SessionId }
  | { kind: 'shortcutForkFailed'; reason: 'unavailable' | 'failed' }
  /**
   * An explicit New Session request that failed. `message` is untranslated:
   * a Host refusal as `code: message` — the stable code stays in the copy so
   * a report can be searched by it — and any other failure's own message.
   */
  | { kind: 'createFailed'; message: string }

/** The notice on display; `seq` keys remounts so a repeated notice restarts its hold. */
export type RowToastState = RowToast & { seq: number }

/**
 * Pin action share (menu row and hover button). The callbacks carry the whole
 * behavior: the Host call, fronting the Session in its saved orders after a
 * pin, and the failure notice. The hooks are the registry-global sets as
 * Sets, so a row reads its own membership with one lookup.
 */
export interface PinSessionInjected {
  hooks: {
    /** Pinned Session ids. */
    pinned: HostObservable<ReadonlySet<SessionId>>
    /** Archived Session ids (pin does not apply to an archived row). */
    archived: HostObservable<ReadonlySet<SessionId>>
  }
  /** Pin a Session; on success it leads its accounts' saved orders, on failure the notice says so. */
  pinSession: (sessionId: SessionId) => void
  /** Unpin a Session; saved positions stay as they are. */
  unpinSession: (sessionId: SessionId) => void
}

/**
 * Archive action share (menu row and hover button). The callbacks carry the
 * whole behavior: the Host call, the notice a success raises, the
 * stop-and-archive confirmation a Host refusal for running work raises, and
 * the diagnostics for any other rejection.
 */
export interface ArchiveSessionInjected {
  hooks: {
    /** Archived Session ids. */
    archived: HostObservable<ReadonlySet<SessionId>>
  }
  /**
   * Archive a Session into the registry-global set: the row keeps its
   * account position and shows per the archived filter; archiving the
   * current session clears the selection into the New Session view state.
   * A Session with running work is not archived by this call: the Host's
   * refusal opens the stop-and-archive confirmation instead.
   */
  archiveSession: (sessionId: SessionId) => void
  /** Remove a Session from the registry-global archived set. */
  unarchiveSession: (sessionId: SessionId) => void
}

/**
 * A stop-and-archive confirmation the archive action asked for: the Host
 * refused the plain archive because this work still runs.
 */
export interface SessionArchiveConfirmRequest {
  /** Session to stop and archive. */
  sessionId: SessionId
  /** The row's display title, named in the dialog. */
  displayTitle: string
  /** What the Host reported running, in family order. */
  activity: readonly SessionActivity[]
}

/**
 * Stop-and-archive dialog share: the pending confirmation, its settlement,
 * and the archive hop that asks the Host to stop the work first.
 */
export interface SessionArchiveConfirmInjected {
  hooks: {
    /** The confirmation asked for, until the dialog consumes or cancels it. */
    archiveRequest: HostObservable<SessionArchiveConfirmRequest | null>
  }
  /** Consume or cancel the pending confirmation. */
  settleSessionArchive: () => void
  /**
   * Archive a Session after the Host stops its running work; resolves once
   * the archive set is durable (the stops settle in the background) and
   * raises the stopped-and-archived notice.
   */
  stopAndArchiveSession: (sessionId: SessionId) => Promise<void>
}

/** Delete action share: the row raises a confirmation with the current title. */
export interface DeleteSessionInjected {
  /** Ask for permanent deletion of one ordinary Session. */
  requestSessionDelete: (sessionId: SessionId, displayTitle: string) => void
}

/** Permanent-deletion confirmation requested by the row action. */
export interface SessionDeleteConfirmRequest {
  /** Session to stop and permanently delete. */
  sessionId: SessionId
  /** Current display title named in the confirmation. */
  displayTitle: string
}

/** Permanent-deletion dialog share. */
export interface SessionDeleteConfirmInjected {
  hooks: {
    /** Pending confirmation until the user cancels or deletion succeeds. */
    deleteRequest: HostObservable<SessionDeleteConfirmRequest | null>
  }
  /** Close the pending confirmation without deleting. */
  settleSessionDelete: () => void
  /** Stop and permanently delete the Session, its stored log, and derived indexes. */
  deleteSession: (sessionId: SessionId) => Promise<void>
}

/** Fork action share. */
export interface ForkSessionInjected {
  /** Fork a Session at its last completed turn; the child arrives through the Host list. */
  forkSession: (sessionId: SessionId) => void
}

/** Rename action share: the row only raises the request; the dialog entry answers it. */
export interface RenameSessionInjected {
  /** Ask for the rename dialog, seeded with the row's current title. */
  requestSessionRename: (sessionId: SessionId, currentTitle: string) => void
}

/** Session ID action share; copying does not open the Session. */
export interface SessionIdInjected {
  /** Copy the complete id and report acceptance or failure through the global toast. */
  copySessionId: (sessionId: SessionId) => Promise<void>
}

/** A Session rename the rename action asked for; the dialog entry opens on it. */
export interface SessionRenameTarget {
  /** Session to rename. */
  sessionId: SessionId
  /** Title the dialog seeds its draft from. */
  currentTitle: string
}

/** Rename dialog share: the pending request, its settlement, and the rename hop the dialog confirms with. */
export interface SessionRenameDialogInjected {
  hooks: {
    /** The rename asked for, until the dialog consumes or cancels it. */
    renameRequest: HostObservable<SessionRenameTarget | null>
  }
  /** Consume or cancel the pending request. */
  settleSessionRename: () => void
  /** Rename a Session (explicit user title; resolves on host acceptance). */
  renameSession: (sessionId: SessionId, title: string) => Promise<void>
}

/** Existing overlay share: the current notice and its dismissal. */
export interface RowToastInjected {
  hooks: {
    /** The notice on display, or none. */
    toast: HostObservable<RowToastState | null>
  }
  /** Take the notice down. */
  dismissToast: () => void
}

/** Business callbacks injected into their keyed Toast presentations. */
export interface RowToastActions {
  /** Undo an archive from its notice. */
  undoArchive: (sessionId: SessionId) => void
  /** Switch the archived filter to "show" so the archived row is back in view. */
  showArchived: () => void
  /** Open the fork source without retrying the fork. */
  openForkSource: (sessionId: SessionId) => void
}

/** Props of the rename dialog entry in `shell.overlay`. */
export type SessionRenameDialogProps =
  PropsRuntime<'shell.overlay'>
  & PropsLocale<'sessionList'>
  & Omit<SessionRenameDialogInjected, 'hooks'>
  & PropsHooks<SessionRenameDialogInjected['hooks']>

/** Props of the stop-and-archive dialog entry in `shell.overlay`. */
export type SessionArchiveConfirmProps =
  PropsRuntime<'shell.overlay'>
  & PropsLocale<'sessionList'>
  & Omit<SessionArchiveConfirmInjected, 'hooks'>
  & PropsHooks<SessionArchiveConfirmInjected['hooks']>

/** Props of the permanent-deletion dialog entry in `shell.overlay`. */
export type SessionDeleteConfirmProps =
  PropsRuntime<'shell.overlay'>
  & PropsLocale<'sessionList'>
  & Omit<SessionDeleteConfirmInjected, 'hooks'>
  & PropsHooks<SessionDeleteConfirmInjected['hooks']>

/** Props of the existing overlay's keyed notice dispatcher. */
export type RowToastProps =
  PropsRuntime<'shell.overlay'>
  & PropsRenderSlots<'workspace.toast'>
  & Pick<RowToastInjected, 'dismissToast'>
  & PropsHooks<RowToastInjected['hooks']>
