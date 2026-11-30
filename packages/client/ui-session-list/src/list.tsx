/**
 * Shared session-list bodies for the sidebar zones: the flat list, the search
 * results, a dedicated zone's own list, the empty placeholder, the zone search
 * pill, and the zone view-options menu. Pure presentation over `./tree.ts` and
 * `./Rows.tsx`; each zone composes these with its own data and store.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  AnimatedRows, HoverCardGroup, IconArchiveOutlineRegular, IconQueueOutlineRegular,
  ZoneSearch, ZoneViewOptions,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionListState, SessionSearchResultItem } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { RemoteEndpoint } from '@deepseek-ai/dsh-api-remote-access/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { UsePanelInfo } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { UseSessionStatus, UseSessions } from '@deepseek-ai/dsh-client-ui-session/client'
import {
  type ArchivedFilter, deriveFlat, deriveSearchResults, type SessionNode,
  type SessionOrderBy, type SessionRowState, pinCurrentBlank,
} from './tree.ts'
import { SearchResultItem, SessionNodeItem } from './Rows.tsx'
import css from './list.module.css'

/** Browser-local order account for the hierarchy-free flat Session list. */
export const FLAT_SESSION_ORDER_KEY = '__flat_session_order__'

/** Secure-zone list grouping: one section per registered folder, or one flat list. */
export type ZoneGroupBy = 'folder' | 'flat'

/** Child-seat renderer threaded from the zone root: the row action lists and the row's ambient seats. */
export type ZoneRowRenderSlot = PropsRenderSlots<
  | 'sidebar.workspaces.session.menu.item'
  | 'sidebar.workspaces.session.row.action'
  | 'sidebar.session.row.trailing'
  | 'sidebar.session.row.leading'
  | 'sidebar.session.row.hover'
>['renderSlot']

/** Framework seats, data, and callbacks every shared list body consumes. */
export type SessionListProps = {
  /** Always-mounted Session list snapshot. */
  list: SessionListState
  /** The zone's own Session ids in the selected order. */
  sessionIds: readonly SessionId[]
  /** Registry-global pin and archive sets plus the archived-visibility choice. */
  rowState: SessionRowState
  /** The zone header's current list-view knobs. */
  listView: { orderBy: SessionOrderBy; archivedFilter: ArchivedFilter; query: string }
  /** Session list snapshot selector. */
  useSessions: UseSessions
  /** Unified UI status by Session. */
  useSessionStatus: UseSessionStatus
  /** Whether the current Peer may call `action` on one Session. */
  useSessionAccess: (sessionId: SessionId, action: RemoteEndpoint) => boolean
  /** Sidebar panel info (active panel id). */
  usePanelInfo: UsePanelInfo
  /** Open a real Session. */
  open: (sessionId: SessionId) => void
  /** Unarchive an archived result row in place. */
  onUnarchive: (sessionId: SessionId) => void
  /** Open the Session rename dialog (a row title double-click). */
  onSessionRenameRequest: (sessionId: SessionId, currentTitle: string) => void
  /** Switch the archived filter back to the default hide-archived view. */
  onLeaveArchivedOnly: () => void
  /** Save a drag order for one list account. */
  setSessionOrder: (accountKey: string, order: readonly SessionId[]) => void
  /** Search current visible conversation messages. */
  searchSessions: (
    query: string,
    signal: AbortSignal,
  ) => Promise<{ items: readonly SessionSearchResultItem[]; hasMore: boolean }>
  /** Maximum number of merged rows rendered for one search. */
  searchResultLimit: number
  /** Whether the list baseline has arrived. */
  listReady: boolean
  /** Grouping, ordering, and filter changes replace the view without row motion. */
  animationResetKey: string
  /** One Session chosen from search that must be exposed and scrolled into view. */
  revealSessionId?: SessionId | undefined
  /** Acknowledge that the chosen Session row has been revealed. */
  onSessionRevealed: (sessionId: SessionId) => void
  /** Child-seat renderer threaded from the zone root. */
  renderSlot: ZoneRowRenderSlot
  /** Workspaces in Host group order, for search result labels. */
  workspaces: readonly WorkspaceView[]
  /** Host account home for POSIX hover-path abbreviation. */
  home?: string | undefined
  /** The session-list locale seat. */
  t: PropsLocale<'sessionList'>['t']
  /** Registered secure folders; a Session inside one belongs to the secure zone. */
  folders?: readonly string[] | undefined
  /** A dedicated zone's list owns its preset sessions, which the browser's own views exclude. */
  includeZoneSessions?: boolean
  /** Archived ids for search result rows. */
  archivedSessionIds: readonly SessionId[]
  /** Search matches follow the archived filter selected for the list. */
  archivedFilter: ArchivedFilter
}

export const SEARCH_DEBOUNCE_MS = 250
/** `session.search` wire bound, measured in JavaScript UTF-16 code units. */
export const SEARCH_QUERY_MAX_CODE_UNITS = 500
/** Non-blank Session rows visible per Workspace while no Session raises its watermark. */
export const SESSION_WATERMARK_BASE = 5
/** Highest watermark that attention-bearing Sessions raise automatically; Show more and search reveals may exceed it. */
export const SESSION_WATERMARK_AUTO_MAX = 50

/** Show the blank row plus the first `watermark` non-blank rows, in list order. */
export function watermarkRows(sessions: readonly SessionNode[], watermark: number): {
  rows: readonly SessionNode[]
  hiddenCount: number
} {
  let count = 0
  const rows = sessions.filter((session) => {
    if (session.blank) return true
    count += 1
    return count <= watermark
  })
  return { rows, hiddenCount: sessions.length - rows.length }
}

/**
 * Smallest watermark that covers every non-blank row within the automatic maximum that is running, has a running
 * child, awaits the user, carries an unread completion, or is current, and the reveal target at any position.
 */
export function requiredWatermark(
  sessions: readonly SessionNode[],
  current: SessionId | undefined,
  revealSessionId: SessionId | undefined,
): number {
  let index = 0
  let required = 0
  for (const session of sessions) {
    if (session.blank) continue
    index += 1
    const attention = index <= SESSION_WATERMARK_AUTO_MAX && (
      session.running || session.runningSubagentCount > 0 || session.pendingInteraction !== undefined
      || session.completed || session.id === current
    )
    if (attention || session.id === revealSessionId) required = index
  }
  return required
}

/** Raise each listed group's watermark to its requirement; returns `marks` itself when nothing rises. */
export function raiseWatermarks(
  marks: Readonly<Record<string, number>>,
  required: ReadonlyMap<string, number>,
): Readonly<Record<string, number>> {
  let raised = marks
  for (const [key, watermark] of required) {
    if (watermark > (raised[key] ?? SESSION_WATERMARK_BASE)) raised = { ...raised, [key]: watermark }
  }
  return raised
}

/** Keep controlled input and RPC payload inside the session.search wire contract. */
export function sanitizeSearchQuery(value: string): string {
  const withoutNul = value.replaceAll('\0', '')
  if (withoutNul.length <= SEARCH_QUERY_MAX_CODE_UNITS) return withoutNul
  let end = SEARCH_QUERY_MAX_CODE_UNITS
  const last = withoutNul.charCodeAt(end - 1)
  const next = withoutNul.charCodeAt(end)
  if (last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) end--
  return withoutNul.slice(0, end)
}

/**
 * Accept the native drag at document level while a row drag is active: row
 * hover still owns the insertion marker, and releasing outside the list must
 * not be rendered as a rejected drop before dragend commits that last marker.
 */
export function useNativeDragAcceptance(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const acceptDrag = (event: DragEvent): void => {
      event.preventDefault()
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'move'
    }
    const acceptDrop = (event: DragEvent): void => { event.preventDefault() }
    document.addEventListener('dragover', acceptDrag)
    document.addEventListener('drop', acceptDrop)
    return () => {
      document.removeEventListener('dragover', acceptDrag)
      document.removeEventListener('drop', acceptDrop)
    }
  }, [active])
}
/**
 * Inline search control for the quick-qa and secure zone section headers. The
 * zone's query lives in the Workspace browser's persisted viewing store, so the
 * pill expands/collapses under the browser's control while the draft survives a
 * zone collapse or reload. Expanding hides the sibling header actions the same
 * way the workspace zone's own search does, so the pill takes the row's
 * remaining width.
 */
export function ZoneSearchControl({ listView, expanded, setExpanded, setQuery, t }: {
  listView: { orderBy: SessionOrderBy; archivedFilter: ArchivedFilter; query: string }
  expanded: boolean
  setExpanded: (expanded: boolean) => void
  setQuery: (query: string) => void
  t: SessionListProps['t']
}) {
  const root = useRef<HTMLDivElement | null>(null)
  const normalizedQuery = listView.query.trim()
  useEffect(() => {
    if (!expanded) return
    const onClick = (event: MouseEvent): void => {
      if (!(event.target instanceof Node) || root.current?.contains(event.target) === true) return
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      if (normalizedQuery !== '') return
      setExpanded(false)
    }
    document.addEventListener('click', onClick)
    return () => { document.removeEventListener('click', onClick) }
  }, [expanded, normalizedQuery, setExpanded])
  return (
    <div ref={root} className={clsx(css.searchSlot, expanded && css.searchSlotExpanded)}>
      <ZoneSearch
        expanded={expanded}
        query={listView.query}
        labels={{
          aria: t('search.sessions.aria'),
          placeholder: t('search.placeholder'),
          clear: t('search.clear'),
        }}
        onExpandedChange={setExpanded}
        onQueryChange={setQuery}
        onClear={() => {
          setQuery('')
          setExpanded(false)
        }}
      />
    </div>
  )
}
/** View-options menu for the quick-qa and secure zones; the secure zone adds folder grouping. */
export function ZoneViewOptionsMenu({ orderBy, archivedFilter, groupBy, onGroupPick, onOrderPick, onArchivedFilterPick, t }: {
  orderBy: SessionOrderBy
  archivedFilter: ArchivedFilter
  groupBy?: ZoneGroupBy
  onGroupPick?: (mode: ZoneGroupBy) => void
  onOrderPick: (mode: SessionOrderBy) => void
  onArchivedFilterPick: (filter: ArchivedFilter) => void
  t: SessionListProps['t']
}) {
  return (
    <ZoneViewOptions
      labels={{
        label: t('viewOptions.label'),
        groupByLabel: t('groupBy.label'),
        groupByWorkspace: t('groupBy.workspace'),
        groupByWorkspaceTree: t('groupBy.workspaceTree'),
        groupByFolder: t('groupBy.folder'),
        groupByFlat: t('groupBy.flat'),
        orderByLabel: t('orderBy.label'),
        orderByManual: t('zone.order.manual'),
        orderByUpdated: t('zone.order.updated'),
        filterByLabel: t('filterBy.label'),
        hideArchived: t('viewOptions.hideArchived'),
        showArchived: t('viewOptions.showArchived'),
        onlyArchived: t('viewOptions.onlyArchived'),
      }}
      sections={groupBy === undefined ? ['order', 'filter'] : ['group', 'order', 'filter']}
      folderMode={groupBy !== undefined}
      groupBy={groupBy}
      orderBy={orderBy}
      archivedFilter={archivedFilter}
      onGroupPick={mode => {
        if (mode === 'folder' || mode === 'flat') onGroupPick?.(mode)
      }}
      onOrderPick={onOrderPick}
      onArchivedFilterPick={onArchivedFilterPick}
    />
  )
}
/** In-flight root-row drag: source identity plus the current insert marker. */
export interface DragState {
  /** Workspace id, or {@link UNGROUPED_KEY} for the browser-local loose-session account. */
  accountKey: string
  sessionId: SessionNode['id']
  /** Source row was pinned at drag start; drop targets share the pinned block. */
  pinned: boolean
  /** Row the marker sits on and which half (insert above/below it). */
  over: { id: SessionNode['id']; half: 'before' | 'after' } | null
}

/** Apply a visible drop to the complete account without removing hidden members. */
export function sessionDragOrder(
  order: readonly SessionId[],
  rows: readonly SessionNode[],
  drag: DragState,
  over: NonNullable<DragState['over']>,
): SessionId[] | undefined {
  const source = rows.find(row => row.id === drag.sessionId)
  const target = rows.find(row => row.id === over.id)
  if (source === undefined || target === undefined || source.blank
    || source.pinned !== drag.pinned || target.pinned !== drag.pinned
    || source.id === target.id || !order.includes(source.id)) return
  const section = rows.filter(row => row.pinned === drag.pinned)
  const sourceIndex = section.findIndex(row => row.id === source.id)
  const withoutSource = section.filter(row => row.id !== source.id)
  const insertAt = withoutSource.findIndex(row => row.id === target.id) + (over.half === 'after' ? 1 : 0)
  if (insertAt === sourceIndex) return
  const next = order.filter(id => id !== source.id)
  const targetIndex = next.indexOf(target.id)
  if (targetIndex === -1) return
  next.splice(targetIndex + (over.half === 'after' ? 1 : 0), 0, source.id)
  return pinCurrentBlank(next, rows.find(row => row.blank)?.id)
}

/** In-flight Workspace-row drag: source identity plus the current marker. */
export interface WorkspaceDragState {
  workspaceId: WorkspaceId
  over: { id: WorkspaceId; half: 'before' | 'after' } | null
}

/** In-flight folder-row drag: source folder plus the current insert marker. */
export interface FolderDragState {
  folder: string
  over: { key: string; half: 'before' | 'after' } | null
}

export function EmptySessions({ rowState, onLeaveArchivedOnly, t }: Pick<SessionListProps, 'rowState' | 'onLeaveArchivedOnly' | 't'>) {
  const archivedOnly = rowState.archivedFilter === 'only'
  return (
    <div className={css.emptyState} data-row-key="empty">
      {archivedOnly ? <IconArchiveOutlineRegular size={24} /> : <IconQueueOutlineRegular size={24} />}
      <div>{archivedOnly ? t('empty.noneArchived') : t('empty.none')}</div>
      {archivedOnly && (
        <button type="button" className={css.emptyAction} onClick={onLeaveArchivedOnly}>
          {t('empty.viewOthers')}
        </button>
      )}
    </div>
  )
}
/** The flat "In one list" body: every session is one draggable top-level row. */
export function FlatList({
  list, sessionIds, rowState, onLeaveArchivedOnly, useSessionStatus, useSessionAccess, open, onSessionRenameRequest,
  usePanelInfo, setSessionOrder, listReady, animationResetKey,
  revealSessionId, onSessionRevealed, renderSlot, home, t,
  includeZoneSessions = false,
  folders,
}: Pick<
  SessionListProps,
  | 'useSessionStatus'
  | 'useSessionAccess'
  | 'open'
  | 'onSessionRenameRequest'
  | 'renderSlot'
  | 'usePanelInfo'
  | 'setSessionOrder'
  | 'animationResetKey'
  | 'revealSessionId'
  | 'onSessionRevealed'
  | 'rowState'
  | 'onLeaveArchivedOnly'
  | 'home'
  | 't'
> & {
  list: SessionListState
  sessionIds: readonly SessionId[]
  listReady: boolean
  /** A dedicated zone's list owns its preset sessions, which the browser's own views exclude. */
  includeZoneSessions?: boolean
  /** Registered secure folders; a Session inside one belongs to the secure zone. */
  folders?: readonly string[] | undefined
}) {
  const panelActive = usePanelInfo(info => info.activePanelId !== null)
  const statuses = useSessionStatus(s => s)
  const rows = useMemo(
    () => deriveFlat(list, sessionIds, rowState, statuses, {
      excludeZoneExclusive: !includeZoneSessions,
      folders,
    }),
    [includeZoneSessions, folders, list, sessionIds, rowState, statuses],
  )
  const [drag, setDrag] = useState<DragState | null>(null)
  const dropCommitted = useRef(false)
  useNativeDragAcceptance(drag !== null)
  const currentId = panelActive
    ? undefined
    : Object.values(list.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const commitDrag = (activeDrag: DragState, over: NonNullable<DragState['over']>): void => {
    if (dropCommitted.current) return
    dropCommitted.current = true
    setDrag(null)
    const nextOrder = sessionDragOrder(sessionIds, rows, activeDrag, over)
    if (nextOrder !== undefined) setSessionOrder(FLAT_SESSION_ORDER_KEY, nextOrder)
  }
  const now = Date.now()
  return (
    <HoverCardGroup className={clsx(css.treeBody, css.wide)}>
      <AnimatedRows
        className={clsx(css.list, css.flatList)}
        role="tree"
        label={t('section.sessions')}
        rowKeys={rows.length === 0 ? ['empty'] : rows.map(row => `session:${row.id}`)}
        ready={listReady && drag === null}
        resetKey={animationResetKey}
      >
        {rows.length === 0 && (
          <EmptySessions rowState={rowState} onLeaveArchivedOnly={onLeaveArchivedOnly} t={t} />
        )}
        {rows.map((node) => {
          const active = drag !== null && drag.pinned === node.pinned
          const normalizeHalf = (half: 'before' | 'after'): 'before' | 'after' =>
            node.blank ? 'after' : half
          return (
            <SessionNodeItem
              key={node.id}
              node={node}
              currentId={currentId}
              now={now}
              onOpen={open}
              onRenameRequest={onSessionRenameRequest}
              renderSlot={renderSlot}
              onReveal={node.id === revealSessionId
                ? () => { onSessionRevealed(node.id) }
                : undefined}
              useSessionAccess={useSessionAccess}
              drag={{
                start: () => {
                  dropCommitted.current = false
                  setDrag({ accountKey: FLAT_SESSION_ORDER_KEY, sessionId: node.id, pinned: node.pinned, over: null })
                },
                active,
                marker: active && drag.over?.id === node.id ? drag.over.half : null,
                hover: (half) => {
                  setDrag(current => current === null ? current : {
                    ...current, over: { id: node.id, half: normalizeHalf(half) },
                  })
                },
                drop: (half) => {
                  if (drag !== null) commitDrag(drag, { id: node.id, half: normalizeHalf(half) })
                },
                end: () => {
                  if (drag?.over !== null && drag?.over !== undefined) commitDrag(drag, drag.over)
                  else setDrag(null)
                  dropCommitted.current = false
                },
              }}
              home={home}
              t={t}
            />
          )
        })}
      </AnimatedRows>
      <span className={css.fade} />
    </HoverCardGroup>
  )
}
export interface RemoteSearchState {
  query: string
  status: 'idle' | 'loading' | 'ready' | 'error'
  items: readonly SessionSearchResultItem[]
  hasMore: boolean
}

/** Flat search body: local metadata matches plus the current Host result page. */
export function SearchResults({
  useSessions,
  useSessionStatus,
  open,
  onUnarchive,
  workspaces,
  archivedSessionIds,
  archivedFilter,
  query,
  remote,
  resultLimit,
  usePanelInfo,
  useSessionAccess,
  restrictTo,
  folders,
  t,
}: Pick<SessionListProps, 'useSessions' | 'useSessionStatus' | 'open' | 't' | 'usePanelInfo' | 'useSessionAccess'> & {
  workspaces: readonly WorkspaceView[]
  archivedSessionIds: readonly SessionNode['id'][]
  /** Search matches follow the archived filter selected for the list. */
  archivedFilter: ArchivedFilter
  /** Unarchive an archived result row in place. */
  onUnarchive: (id: SessionNode['id']) => void
  query: string
  remote: RemoteSearchState
  resultLimit: number
  /** When present, keep both local and content matches inside these Session ids. */
  restrictTo?: ReadonlySet<SessionId> | undefined
  /** Registered secure folders; a Session inside one belongs to the secure zone. */
  folders?: readonly string[] | undefined
}) {
  const panelActive = usePanelInfo(info => info.activePanelId !== null)
  const list = useSessions(s => s)
  const statuses = useSessionStatus(s => s)
  const currentRemote = remote.query === query
    ? remote
    : { query, status: 'loading' as const, items: [], hasMore: false }
  const results = useMemo(
    () => deriveSearchResults(
      list,
      workspaces,
      query,
      archivedSessionIds,
      archivedFilter,
      statuses,
      currentRemote,
      resultLimit,
      restrictTo,
      folders,
    ),
    [list, workspaces, query, archivedSessionIds, archivedFilter, statuses, currentRemote, resultLimit, restrictTo, folders],
  )
  const pending = currentRemote.status === 'loading'
  const currentId = panelActive
    ? undefined
    : Object.values(list.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)?.id

  return (
    <div className={clsx(css.treeBody, css.wide)}>
      <div className={css.list}>
        <div className={css.searchTree} role="tree" aria-label={t('search.results.aria')}>
          {results.items.map(result => (
            <SearchResultItem
              key={result.id}
              result={result}
              currentId={currentId}
              onOpen={open}
              onUnarchive={onUnarchive}
              useSessionAccess={useSessionAccess}
              showWorkspace={restrictTo === undefined}
              t={t}
            />
          ))}
        </div>
        {pending && (
          /* Two skeleton rows on an empty list, one when local matches already
             show and only the content hits are outstanding. */
          <div role="status" aria-label={t('search.pending')}>
            {(results.items.length === 0 ? [0, 1] : [0]).map(i => (
              <div key={i} className={css.skeletonRow} aria-hidden="true">
                <span className={css.skeletonDot} />
                <span className={css.skeletonBars}>
                  <span className={css.skeletonBar} />
                  <span className={clsx(css.skeletonBar, css.skeletonBarWide)} />
                </span>
              </div>
            ))}
          </div>
        )}
        {!pending && results.items.length === 0 && (
          <div className={css.empty}>{t('search.noMatches')}</div>
        )}
        {results.hasMore && (
          <div className={css.searchStatus}>
            {t('search.hasMore', { n: resultLimit })}
          </div>
        )}
      </div>
      <span className={css.fade} />
    </div>
  )
}
/** One dedicated sidebar zone's list body: the shared flat list or search results, restricted to the zone's own Sessions. */
export function ZoneList({
  list, sessionIds, rowState, listView,
  useSessions, useSessionStatus, useSessionAccess, usePanelInfo,
  open, searchOpen, onUnarchive, onSessionRenameRequest, onLeaveArchivedOnly, setSessionOrder,
  searchSessions, searchResultLimit, listReady, animationResetKey,
  revealSessionId, onSessionRevealed, renderSlot, workspaces, home, t, folders,
}: SessionListProps & { searchOpen: (sessionId: SessionId) => void }) {
  const normalizedQuery = sanitizeSearchQuery(listView.query).trim()
  const [remoteSearch, setRemoteSearch] = useState<RemoteSearchState>({
    query: '',
    status: 'idle',
    items: [],
    hasMore: false,
  })
  useEffect(() => {
    if (normalizedQuery === '') {
      setRemoteSearch({ query: '', status: 'idle', items: [], hasMore: false })
      return
    }
    const controller = new AbortController()
    setRemoteSearch({ query: normalizedQuery, status: 'loading', items: [], hasMore: false })
    const timer = window.setTimeout(() => {
      searchSessions(normalizedQuery, controller.signal).then((result) => {
        if (controller.signal.aborted) return
        setRemoteSearch({ query: normalizedQuery, status: 'ready', items: result.items, hasMore: result.hasMore })
      }).catch(() => {
        if (controller.signal.aborted) return
        setRemoteSearch({ query: normalizedQuery, status: 'error', items: [], hasMore: false })
      })
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [normalizedQuery, searchSessions])
  const restrictTo = useMemo(() => new Set(sessionIds), [sessionIds])
  if (normalizedQuery !== '') {
    return (
      <SearchResults
        usePanelInfo={usePanelInfo}
        useSessionAccess={useSessionAccess}
        useSessions={useSessions}
        useSessionStatus={useSessionStatus}
        open={searchOpen}
        onUnarchive={onUnarchive}
        workspaces={workspaces}
        archivedSessionIds={rowState.archivedSessionIds}
        archivedFilter={rowState.archivedFilter}
        query={normalizedQuery}
        remote={remoteSearch}
        resultLimit={searchResultLimit}
        restrictTo={restrictTo}
        folders={folders}
        t={t}
      />
    )
  }
  return (
    <FlatList
      useSessionAccess={useSessionAccess}
      usePanelInfo={usePanelInfo}
      list={list}
      sessionIds={sessionIds}
      includeZoneSessions
      folders={folders}
      rowState={rowState}
      onLeaveArchivedOnly={onLeaveArchivedOnly}
      listReady={listReady}
      animationResetKey={animationResetKey}
      useSessionStatus={useSessionStatus}
      open={open}
      onSessionRenameRequest={onSessionRenameRequest}
      renderSlot={renderSlot}
      setSessionOrder={setSessionOrder}
      revealSessionId={revealSessionId}
      onSessionRevealed={onSessionRevealed}
      home={home}
      t={t}
    />
  )
}
