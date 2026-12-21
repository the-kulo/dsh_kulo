/**
 * Archive-notice toast contracts. The archive notices read the workspace
 * viewing store (archived-filter visibility), so their registrations live with
 * the workspace zone that owns that store.
 */
import type {
  InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime, PropsStore,
} from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RowToastState } from '@deepseek-ai/dsh-client-ui-zone-shell/client'
import type { ToastDisplay } from '@deepseek-ai/dsh-client-ui-zone-shell/client'
import type { WorkspaceViewStoreHandle } from './slots.ts'

/** The two archive notices. */
export type ArchiveToastNotice = Extract<RowToastState, { kind: 'archived' | 'stoppedAndArchived' }>

/** Archive adapters read the viewing store and expose the archived-filter action. */
export interface ArchiveToastInjected {
  /** Localized display mapping. */
  display: (notice: ArchiveToastNotice, t: PropsLocale<'sessionList'>['t'], dismiss: () => void) => ToastDisplay
  /** The "show archived" action, offered while archived rows are hidden. */
  filterAction: (t: PropsLocale<'sessionList'>['t'], dismiss: () => void) => NonNullable<ToastDisplay['actions']>[number]
}

/** Archive adapter props with its injected action and viewing-state seats. */
export type ArchiveToastEntryProps =
  PropsRuntime<'workspace.toast', 'archived' | 'stoppedAndArchived'>
  & PropsLocale<'sessionList'>
  & PropsRenderFactories
  & PropsStore<WorkspaceViewStoreHandle>
  & InjectFace<ArchiveToastInjected>
