/**
 * The quick-answers zone body: a flat list of the tool-free quick-qa Sessions,
 * with the shared zone search pill and view options. A quick-qa Session never
 * joins a Workspace, so the list has no folder grouping and no Workspace chip.
 */
import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { IconLeafOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  orderByRecency, pinCurrentBlank, reconcileManualOrder, ZoneFrame, ZoneList, ZoneSearchControl,
  ZoneViewOptionsMenu, zoneSessionIds,
} from '@deepseek-ai/dsh-client-ui-session-list'
import type { createQuickQaZoneStore } from './stores.ts'
import css from './QuickQaZone.module.css'

/** Quick-answer zone injected share. */
export interface QuickQaZoneInjected {
  /** Create and open one quick-answer conversation. */
  startSession: () => void
}

/** Props of the quick-answers zone entry. */
export type QuickQaZoneProps =
  PropsRuntime<'sidebar.workspaces.zone'>
  & PropsStore<ReturnType<typeof createQuickQaZoneStore>>
  & InjectFace<QuickQaZoneInjected>
  & PropsLocale<'sessionList'>

/**
 * Render the quick-answers zone.
 * @param props - zone owner share, store, injected creation callback, and locale seat.
 * @returns the zone element tree.
 */
export function QuickQaZone({
  wide,
  expandSidebar,
  renderSlot,
  useActiveZone,
  setActiveZone,
  useSessions,
  useSessionStatus,
  useSessionAccess,
  usePanelInfo,
  useWorkspaces,
  useStore,
  actions,
  open,
  unarchiveSession,
  requestSessionRename,
  notifyArchivedNotOpenable,
  searchSessions,
  searchResultLimit,
  startSession,
  t,
}: QuickQaZoneProps) {
  const list = useSessions(state => state)
  const archivedSessionIds = useWorkspaces(state => state.archivedSessionIds)
  const pinnedSessionIds = useWorkspaces(state => state.pinnedSessionIds)
  const view = useStore(state => state)
  const expanded = useActiveZone(zone => zone === 'quick-qa')
  const [searchExpanded, setSearchExpanded] = useState(view.query !== '')
  const [revealSessionId, setRevealSessionId] = useState<SessionId | undefined>(undefined)
  const memberIds = useMemo(() => zoneSessionIds(list, 'quick-qa'), [list])
  const orderState = useMemo(
    () => ({ pinnedSessionIds, archivedSessionIds }),
    [archivedSessionIds, pinnedSessionIds],
  )
  const rowState = useMemo(
    () => ({ ...orderState, archivedFilter: view.archivedFilter }),
    [orderState, view.archivedFilter],
  )
  const mainSessionId = Object.values(list.byId)
    .find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const currentBlank = mainSessionId !== undefined && list.byId[mainSessionId]?.blank === true
    ? mainSessionId
    : undefined
  const orderedIds = useMemo(() => {
    const base = view.orderBy === 'updated'
      ? orderByRecency(memberIds, list.byId)
      : reconcileManualOrder(memberIds, view.manualOrder, list.byId, orderState)
    return pinCurrentBlank(
      base,
      currentBlank !== undefined && memberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  }, [currentBlank, list.byId, memberIds, orderState, view.manualOrder, view.orderBy])
  const guardedOpen = (sessionId: SessionId): void => {
    if (archivedSessionIds.includes(sessionId)) {
      notifyArchivedNotOpenable()
      return
    }
    open(sessionId)
  }
  const searchOpen = (sessionId: SessionId): void => {
    if (archivedSessionIds.includes(sessionId)) {
      notifyArchivedNotOpenable()
      return
    }
    actions.setListView({ query: '' })
    setSearchExpanded(false)
    setRevealSessionId(sessionId)
    open(sessionId)
  }

  return (
    <ZoneFrame
      sectionKey="quick-qa"
      title={t('zone.quickQa')}
      newLabel={t('zone.quickQa.new')}
      expanded={expanded}
      onExpandedChange={(next) => { setActiveZone(next ? 'quick-qa' : undefined) }}
      onNew={startSession}
      wide={wide}
      expandSidebar={expandSidebar}
      icon={<IconLeafOutlineRegular size={18} />}
    >
      <div className={css.zoneContent}>
        <div className={css.sectionHeader}>
          <ZoneSearchControl
            listView={view}
            expanded={searchExpanded}
            setExpanded={setSearchExpanded}
            setQuery={(query) => { actions.setListView({ query }) }}
            t={t}
          />
          <div className={clsx(css.headerActions, searchExpanded && css.headerActionsHidden)}>
            <ZoneViewOptionsMenu
              orderBy={view.orderBy}
              archivedFilter={view.archivedFilter}
              onOrderPick={(mode) => { actions.setListView({ orderBy: mode }) }}
              onArchivedFilterPick={(filter) => { actions.setListView({ archivedFilter: filter }) }}
              t={t}
            />
          </div>
        </div>
        <div className={css.listArea}>
          <ZoneList
            list={list}
            sessionIds={orderedIds}
            rowState={rowState}
            listView={view}
            useSessions={useSessions}
            useSessionStatus={useSessionStatus}
            useSessionAccess={useSessionAccess}
            usePanelInfo={usePanelInfo}
            open={guardedOpen}
            searchOpen={searchOpen}
            onUnarchive={unarchiveSession}
            onSessionRenameRequest={requestSessionRename}
            onLeaveArchivedOnly={() => { actions.setListView({ archivedFilter: 'default' }) }}
            setSessionOrder={(_accountKey, order) => { actions.setListView({ orderBy: 'manual', manualOrder: order }) }}
            searchSessions={searchSessions}
            searchResultLimit={searchResultLimit}
            listReady={list.phase === 'ready'}
            animationResetKey={`quick-qa/${view.orderBy}/${view.archivedFilter}`}
            revealSessionId={revealSessionId}
            onSessionRevealed={() => { setRevealSessionId(undefined) }}
            renderSlot={renderSlot}
            workspaces={[]}
            archivedSessionIds={archivedSessionIds}
            archivedFilter={view.archivedFilter}
            home={undefined}
            t={t}
          />
        </div>
      </div>
    </ZoneFrame>
  )
}
