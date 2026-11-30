/**
 * The one expanded sidebar zone. The three zones are mutually exclusive: the
 * region owns this single persisted fact and injects it into every zone entry,
 * so opening one folds the other two and a reload restores the open zone.
 */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'

/** The sidebar session zones, in rail and list order. */
export type ZoneId = 'quick-qa' | 'workspace' | 'secure'

/** Persisted active-zone state; an omitted zone reads as none expanded. */
type ActiveZoneState = {
  activeZone?: ZoneId
}

/** Write set of the active-zone store. */
type ActiveZoneActions = {
  setActiveZone: (draft: ActiveZoneState, zone: ZoneId | undefined) => void
}

/**
 * Create the active-zone store handle.
 * @returns the store handle (spec + type + identity + factory in one).
 */
export function createActiveZoneStore(): EngineStoreHandle<ActiveZoneState, ActiveZoneActions> {
  return defineStore({
    init: (): ActiveZoneState => ({}),
    persist: 'dsh.zone.active.v1',
    actions: {
      setActiveZone: (d, zone: ZoneId | undefined) => {
        if (zone === undefined) delete d.activeZone
        else d.activeZone = zone
      },
    },
  })
}
