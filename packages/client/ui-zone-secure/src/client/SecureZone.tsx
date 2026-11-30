/**
 * The secure zone body: the registered-folder grouped list (or a flat list),
 * the shared zone search pill and view options, the add-folder flow, and the
 * zone's new-conversation action. Folder membership follows the Host's zone
 * roots, so a Session inside a registered folder belongs here.
 */
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { Button, IconLockOutlineRegular, Modal, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls the shared common vocabulary into the `t` seat.
import type {} from '@deepseek-ai/dsh-client-locale/client'
import {
  deriveFolderGroups, type SecureFolderGroup, folderGroupKey,
  orderByRecency, pinCurrentBlank, reconcileManualOrder, sanitizeSearchQuery,
  ZoneFrame, ZoneGroupBy, ZoneList, ZoneSearchControl, ZoneViewOptionsMenu, zoneSessionIds,
} from '@deepseek-ai/dsh-client-ui-session-list'
import type { createSecureZoneStore } from './stores.ts'
import { SecureZoneTree } from './SecureZoneTree.tsx'
import css from './SecureZone.module.css'

/** Secure-zone injected share. */
export interface SecureZoneInjected {
  /**
   * Create and open a secure conversation. With `cwd`, the Session runs in one
   * registered secure folder; without it, the Host picks the zone directory or
   * the current Workspace.
   */
  startSession: (cwd?: string) => void
}

/** Props of the secure zone entry. */
export type SecureZoneProps =
  PropsRuntime<'sidebar.workspaces.zone'>
  & PropsStore<ReturnType<typeof createSecureZoneStore>>
  & InjectFace<SecureZoneInjected>
  & PropsLocale<'sessionList'>

/** Minimal register-only directory flow: opens the region's picker occupant and adopts the picked path. */
function SecurePickFlow({ open, busy, useDirectoryFlow, renderSlot, onPicked, onCancel, t }: {
  open: boolean
  busy: boolean
  useDirectoryFlow: (selector: (occupied: boolean) => boolean) => boolean
  renderSlot: (key: 'sidebar.workspaces.directoryFlow', owner: {
    open: boolean
    busy: boolean
    onPicked: (path: string) => void
    onCancel: () => void
    onError: (message: string) => void
  }) => ReactNode
  onPicked: (path: string) => void
  onCancel: () => void
  t: SecureZoneProps['t']
}) {
  const [flowOpen, setFlowOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const available = useDirectoryFlow(occupied => occupied)
  useEffect(() => {
    if (open && available) setFlowOpen(true)
    if (!open) setFlowOpen(false)
  }, [open, available])
  // An occupant that unloads mid-interaction leaves nobody to cancel.
  useEffect(() => {
    if (flowOpen && !available) setFlowOpen(false)
  }, [flowOpen, available])
  return (
    <>
      {renderSlot('sidebar.workspaces.directoryFlow', {
        open: flowOpen,
        busy,
        onPicked: (path) => {
          setFlowOpen(false)
          onPicked(path)
        },
        onCancel: () => {
          setFlowOpen(false)
          onCancel()
        },
        onError: (message) => {
          setFlowOpen(false)
          setError(message)
        },
      })}
      <Modal
        open={error !== null}
        onClose={() => { setError(null) }}
        closeLabel={t('close')}
        title={t('folderError.title')}
        footer={(
          <>
            <Button variant="outline" className={css.modalAction} onClick={() => { setError(null) }}>{t('cancel')}</Button>
            <Button variant="primary" className={css.modalAction} disabled={!available} onClick={() => { setError(null); setFlowOpen(true) }}>{t('folderError.retry')}</Button>
          </>
        )}
      >
        <div className={css.modalError} role="alert">{error}</div>
      </Modal>
    </>
  )
}

/**
 * Render the secure zone.
 * @param props - zone owner share, store, injected creation callback, and locale seat.
 * @returns the zone element tree.
 */
export function SecureZone({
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
  useSecureDirs,
  useDirectoryFlow,
  useStore,
  actions,
  open,
  unarchiveSession,
  requestSessionRename,
  notifyArchivedNotOpenable,
  searchSessions,
  searchResultLimit,
  registerSecureDir,
  removeSecureDir,
  reorderSecureDir,
  setDirectoryBusy,
  startSession,
  t,
}: SecureZoneProps) {
  const list = useSessions(state => state)
  const statuses = useSessionStatus(state => state)
  const archivedSessionIds = useWorkspaces(state => state.archivedSessionIds)
  const pinnedSessionIds = useWorkspaces(state => state.pinnedSessionIds)
  const secureDirs = useSecureDirs(state => state)
  const folders = secureDirs.roots
  const view = useStore(state => state)
  const expanded = useActiveZone(zone => zone === 'secure')
  const [searchExpanded, setSearchExpanded] = useState(view.query !== '')
  const [revealSessionId, setRevealSessionId] = useState<SessionId | undefined>(undefined)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [adopting, setAdopting] = useState(false)
  const addButtonRef = useRef<HTMLButtonElement | null>(null)
  const directoryFlowAvailable = useDirectoryFlow(occupied => occupied)

  const memberIds = useMemo(
    () => zoneSessionIds(list, 'secure', secureDirs.isolationRoots),
    [secureDirs.isolationRoots, list],
  )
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
  const groupBy = view.groupBy ?? 'folder'
  const queryActive = sanitizeSearchQuery(view.query).trim() !== ''
  const dirError = queryActive || secureDirs.status !== 'error'
    ? null
    : <div className={css.secureDirsError}>{t('zone.secure.dirsFailed')}</div>
  const folderGroups = useMemo<SecureFolderGroup[]>(() => {
    if (folders.length === 0) return []
    const zoneManual = view.sessionOrderByAccount
    return folders.map(folder => {
      const members = memberIds.filter(id => folderGroupKey(list.byId[id]?.cwd, folders) === folder)
      const baseOrder = view.orderBy === 'updated'
        ? orderByRecency(members, list.byId)
        : reconcileManualOrder(members, zoneManual?.[folder] ?? view.manualOrder, list.byId, orderState)
      return {
        path: folder,
        sessionIds: pinCurrentBlank(
          baseOrder,
          currentBlank !== undefined && members.includes(currentBlank) ? currentBlank : undefined,
        ),
      }
    })
  }, [currentBlank, folders, list.byId, memberIds, orderState, view.manualOrder, view.orderBy, view.sessionOrderByAccount])
  const groups = useMemo(
    () => deriveFolderGroups(list, folderGroups, memberIds, rowState, statuses, {
      expandedGroups: [...folders, ''].filter(key => view.groupExpansion?.[key] !== false),
      ...(view.orderBy === 'updated'
        ? {}
        : { ungroupedOrder: view.sessionOrderByAccount?.[''] ?? view.manualOrder }),
    }),
    [folders, folderGroups, list, memberIds, rowState, statuses, view.groupExpansion, view.manualOrder, view.orderBy, view.sessionOrderByAccount],
  )
  // The folder the current Session runs in expands with the zone.
  useEffect(() => {
    if (mainSessionId === undefined || secureDirs.status !== 'ready') return
    const key = folderGroupKey(list.byId[mainSessionId]?.cwd, folders)
    if (view.groupExpansion?.[key] !== undefined) return
    actions.setGroupExpanded(key, true)
  }, [actions, folders, list.byId, mainSessionId, secureDirs.status, view.groupExpansion])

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
  const animationResetKey = `secure/${view.orderBy}/${view.archivedFilter}`

  return (
    <>
      <ZoneFrame
        sectionKey="secure"
        title={t('zone.secure')}
        newLabel={t('zone.secure.new')}
        expanded={expanded}
        onExpandedChange={(next) => { setActiveZone(next ? 'secure' : undefined) }}
        onNew={() => { startSession() }}
        wide={wide}
        expandSidebar={expandSidebar}
        icon={<IconLockOutlineRegular size={18} />}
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
                groupBy={groupBy}
                onGroupPick={(mode) => { actions.setListView({ groupBy: mode as ZoneGroupBy }) }}
                onOrderPick={(mode) => { actions.setListView({ orderBy: mode }) }}
                onArchivedFilterPick={(filter) => { actions.setListView({ archivedFilter: filter }) }}
                t={t}
              />
              {directoryFlowAvailable && (
                <Tooltip label={t('zone.secure.add')} side="bottom" delayMs={500}>
                  <button
                    ref={addButtonRef}
                    type="button"
                    className={css.iconButton}
                    aria-label={t('zone.secure.add')}
                    onClick={() => { setPickerOpen(true) }}
                  >
                    <IconLockOutlineRegular size={16} />
                  </button>
                </Tooltip>
              )}
            </div>
          </div>
          <div className={css.listArea}>
            {dirError}
            {queryActive || groupBy === 'flat'
              ? (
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
                  animationResetKey={animationResetKey}
                  revealSessionId={revealSessionId}
                  onSessionRevealed={() => { setRevealSessionId(undefined) }}
                  renderSlot={renderSlot}
                  workspaces={[]}
                  archivedSessionIds={archivedSessionIds}
                  archivedFilter={view.archivedFilter}
                  folders={folders}
                  t={t}
                />
              )
              : (
                <SecureZoneTree
                  list={list}
                  folders={folders}
                  groups={groups}
                  rowState={rowState}
                  useSessionAccess={useSessionAccess}
                  usePanelInfo={usePanelInfo}
                  open={guardedOpen}
                  requestSessionRename={requestSessionRename}
                  renderSlot={renderSlot}
                  setGroupExpanded={(key, next) => { actions.setGroupExpanded(key, next) }}
                  setSessionOrder={(key, order) => { actions.setSessionOrder(key, order) }}
                  onRemoveFolder={removeSecureDir}
                  onReorderFolder={reorderSecureDir}
                  onCreateInFolder={startSession}
                  onCreateInZone={() => { startSession() }}
                  onLeaveArchivedOnly={() => { actions.setListView({ archivedFilter: 'default' }) }}
                  revealSessionId={revealSessionId}
                  onSessionRevealed={() => { setRevealSessionId(undefined) }}
                  home={undefined}
                  animationResetKey={animationResetKey}
                  t={t}
                />
              )}
          </div>
        </div>
      </ZoneFrame>

      <SecurePickFlow
        open={pickerOpen}
        busy={adopting}
        useDirectoryFlow={useDirectoryFlow}
        renderSlot={renderSlot}
        onPicked={(path) => {
          setPickerOpen(false)
          setAdopting(true)
          setDirectoryBusy(true)
          void registerSecureDir(path).finally(() => {
            setAdopting(false)
            setDirectoryBusy(false)
          })
        }}
        onCancel={() => { setPickerOpen(false) }}
        t={t}
      />
    </>
  )
}
