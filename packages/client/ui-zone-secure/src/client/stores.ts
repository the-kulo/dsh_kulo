/**
 * The secure zone's list viewing store: ordering, archived visibility, the
 * header search draft, folder grouping, per-folder expansion, and the saved
 * manual orders. Persisted across reloads; the zone entry declares it.
 */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ArchivedFilter, SessionOrderBy, ZoneGroupBy } from '@deepseek-ai/dsh-client-ui-session-list'

/** One secure zone's list viewing state. */
export type SecureViewState = {
  orderBy: SessionOrderBy
  archivedFilter: ArchivedFilter
  /** Title filter draft the zone header search writes; '' means no filter. */
  query: string
  /** Saved manual order for the flat list; recency fallback when absent. */
  manualOrder?: readonly SessionId[]
  /** Folder grouping choice; omitted reads as the folder-grouped default. */
  groupBy?: ZoneGroupBy
  /** Folder-group expansion keyed by folder path. */
  groupExpansion?: Record<string, boolean>
  /** Saved manual order per folder group. */
  sessionOrderByAccount?: Record<string, SessionId[]>
}

/** Write set of the secure viewing store. */
type SecureViewActions = {
  setListView: (draft: SecureViewState, view: Partial<SecureViewState>) => void
  setGroupExpanded: (draft: SecureViewState, groupKey: string, expanded: boolean) => void
  setSessionOrder: (draft: SecureViewState, groupKey: string, order: readonly SessionId[]) => void
}

/**
 * Create the secure zone viewing store handle.
 * @returns the store handle (spec + type + identity + factory in one).
 */
export function createSecureZoneStore(): EngineStoreHandle<SecureViewState, SecureViewActions> {
  return defineStore({
    init: (): SecureViewState => ({ orderBy: 'updated', archivedFilter: 'default', query: '' }),
    persist: 'dsh.zone.secure.view.v1',
    actions: {
      setListView: (d, view: Partial<SecureViewState>) => { Object.assign(d, view) },
      setGroupExpanded: (d, groupKey: string, expanded: boolean) => {
        d.groupExpansion = { ...d.groupExpansion, [groupKey]: expanded }
      },
      setSessionOrder: (d, groupKey: string, order: readonly SessionId[]) => {
        d.sessionOrderByAccount = { ...d.sessionOrderByAccount, [groupKey]: [...order] }
      },
    },
  })
}
