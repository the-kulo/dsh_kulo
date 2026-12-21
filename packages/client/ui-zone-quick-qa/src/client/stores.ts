/**
 * The quick-answer zone's list viewing store: ordering, archived visibility,
 * the header search draft, and the saved manual order. Persisted across
 * reloads; the zone entry declares it as its store seat.
 */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ArchivedFilter, SessionOrderBy } from '@deepseek-ai/dsh-client-ui-session-list'

/** One quick-answer zone's list viewing state. */
export type QuickQaViewState = {
  orderBy: SessionOrderBy
  archivedFilter: ArchivedFilter
  /** Title filter draft the zone header search writes; '' means no filter. */
  query: string
  /** Saved manual order; recency fallback when absent. */
  manualOrder?: readonly SessionId[]
}

/** Write set of the quick-answer viewing store. */
type QuickQaViewActions = {
  setListView: (draft: QuickQaViewState, view: Partial<QuickQaViewState>) => void
}

/**
 * Create the quick-answer zone viewing store handle.
 * @returns the store handle (spec + type + identity + factory in one).
 */
export function createQuickQaZoneStore(): EngineStoreHandle<QuickQaViewState, QuickQaViewActions> {
  return defineStore({
    init: (): QuickQaViewState => ({ orderBy: 'updated', archivedFilter: 'default', query: '' }),
    persist: 'dsh.zone.quickQa.view.v1',
    actions: {
      setListView: (d, view: Partial<QuickQaViewState>) => { Object.assign(d, view) },
    },
  })
}
