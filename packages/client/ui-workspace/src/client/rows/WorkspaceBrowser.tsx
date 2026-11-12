/**
 * The workspace/session browsing region filling the sidebar shell's
 * `sidebar.workspaces` hole: section header (title + view options + add
 * workspace), search, the grouped tree or flat list, and the workspace
 * dialogs. Wide state renders the full browser with all three sidebar zones
 * (quick answers / workspace / secure zone); rail state renders the three zone
 * icon buttons as 36px controls on the shell's shared rail entry path, each
 * expanding the sidebar and opening its zone through the owner share. The
 * quick-qa and secure zones render the same session rows as the workspace
 * zone — the shared FlatList/SearchResults bodies plus the row action slots —
 * so all three zones carry one session-row capability. Adding is the header
 * button's one action, so it raises the directory flow with no menu in
 * between; the flow and its error dialog live in WorkspacePicker (same
 * package — direct composition, no slot between them). A Session row's "…"
 * menu and hover buttons are the `sidebar.workspaces.session.menu.item` and
 * `sidebar.workspaces.session.row.action` lists rendered through this entry's
 * `renderSlot`; the actions in them, this package's own included, are slot
 * entries with their own behavior, so this component threads no action
 * callbacks and hosts no action surface.
 */
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  AnimatedRows, Button, HoverCardGroup, IconArchiveOutlineRegular,
  IconBookOutlineRegular, IconCloseFillRegular, IconLeafOutlineRegular, IconLockOutlineRegular,
  IconProjectAddOutlineRegular, IconQueueOutlineRegular, IconSearchOutlineRegular,
  Modal, Tooltip,
  ZoneSearch, ZoneViewOptions,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  SessionListState, SessionSearchResultItem,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import type { ArchivedFilter, GroupNode, SessionNode, SessionOrderBy, SessionRowState } from '../tree.ts'
import {
  deriveFlat, deriveFolderGroups, deriveGroups, deriveSearchResults, folderGroupKey, orderByRecency,
  owningGroupKey, owningParentFolder, pinCurrentBlank, reconcileManualOrder, sessionMemberIds,
  type SecureFolderGroup, type SecureFolderNode, UNGROUPED_KEY, zoneSessionIds,
} from '../tree.ts'
import { ProjectRowItem, SearchResultItem, SecureFolderRow, SessionNodeItem } from './Rows.tsx'
import { AccordionSection } from './AccordionSection.tsx'
import { FLAT_SESSION_ORDER_KEY, type SessionGroupBy, type ZoneGroupBy } from '../stores.ts'
import { WorkspacePickFlow } from '../WorkspacePicker.tsx'
import css from './WorkspaceBrowser.module.css'

/**
 * Column slide length (--ds-transition-duration-slow): rail-search focus waits it out —
 * focus() forces a synchronous layout and would jank the slide.
 */
const EXPAND_SLIDE_MS = 300
/** Pause between the latest keystroke and a Host content-search request. */
const SEARCH_DEBOUNCE_MS = 250
/** `session.search` wire bound, measured in JavaScript UTF-16 code units. */
const SEARCH_QUERY_MAX_CODE_UNITS = 500
/** Non-blank Session rows visible per Workspace while no Session raises its watermark. */
const SESSION_WATERMARK_BASE = 5
/** Highest watermark that attention-bearing Sessions raise automatically; Show more and search reveals may exceed it. */
const SESSION_WATERMARK_AUTO_MAX = 50

/** Show the blank row plus the first `watermark` non-blank rows, in list order. */
function watermarkRows(sessions: readonly SessionNode[], watermark: number): {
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
function requiredWatermark(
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
function raiseWatermarks(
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
function sanitizeSearchQuery(value: string): string {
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
function useNativeDragAcceptance(active: boolean): void {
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

/** Grouping, ordering, and archived-filter menu, on the shared zone view-options control. */
function ViewOptionsMenu({ groupBy, orderBy, archivedFilter, onGroupPick, onOrderPick, onArchivedFilterPick, t }: {
  groupBy: SessionGroupBy
  orderBy: SessionOrderBy
  archivedFilter: ArchivedFilter
  onGroupPick: (mode: SessionGroupBy) => void
  onOrderPick: (mode: SessionOrderBy) => void
  onArchivedFilterPick: (filter: ArchivedFilter) => void
  t: WorkspaceBrowserProps['t']
}) {
  return (
    <ZoneViewOptions
      labels={{
        label: t('viewOptions.label'),
        groupByLabel: t('groupBy.label'),
        groupByWorkspace: t('groupBy.workspace'),
        groupByWorkspaceTree: t('groupBy.workspaceTree'),
        groupByFlat: t('groupBy.flat'),
        orderByLabel: t('orderBy.label'),
        orderByManual: t('orderBy.manual'),
        orderByUpdated: t('orderBy.updated'),
        filterByLabel: t('filterBy.label'),
        hideArchived: t('viewOptions.hideArchived'),
        showArchived: t('viewOptions.showArchived'),
        onlyArchived: t('viewOptions.onlyArchived'),
      }}
      sections={['group', 'order', 'filter']}
      groupBy={groupBy}
      orderBy={orderBy}
      archivedFilter={archivedFilter}
      onGroupPick={mode => {
        if (mode === 'workspace' || mode === 'workspace-tree' || mode === 'flat') onGroupPick(mode)
      }}
      onOrderPick={onOrderPick}
      onArchivedFilterPick={onArchivedFilterPick}
      stopPropagation
    />
  )
}

/**
 * Inline search control for the quick-qa and secure zone section headers. The
 * zone's query lives in the Workspace browser's persisted viewing store, so the
 * pill expands/collapses under the browser's control while the draft survives a
 * zone collapse or reload. Expanding hides the sibling header actions the same
 * way the workspace zone's own search does, so the pill takes the row's
 * remaining width.
 */
function ZoneSearchControl({ listView, expanded, setExpanded, setQuery, t }: {
  listView: { orderBy: SessionOrderBy; archivedFilter: ArchivedFilter; query: string }
  expanded: boolean
  setExpanded: (expanded: boolean) => void
  setQuery: (query: string) => void
  t: WorkspaceBrowserProps['t']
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
function ZoneViewOptionsMenu({ orderBy, archivedFilter, groupBy, onGroupPick, onOrderPick, onArchivedFilterPick, t }: {
  orderBy: SessionOrderBy
  archivedFilter: ArchivedFilter
  groupBy?: ZoneGroupBy
  onGroupPick?: (mode: ZoneGroupBy) => void
  onOrderPick: (mode: SessionOrderBy) => void
  onArchivedFilterPick: (filter: ArchivedFilter) => void
  t: WorkspaceBrowserProps['t']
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
interface DragState {
  /** Workspace id, or {@link UNGROUPED_KEY} for the browser-local loose-session account. */
  accountKey: string
  sessionId: SessionNode['id']
  /** Source row was pinned at drag start; drop targets share the pinned block. */
  pinned: boolean
  /** Row the marker sits on and which half (insert above/below it). */
  over: { id: SessionNode['id']; half: 'before' | 'after' } | null
}

/** Apply a visible drop to the complete account without removing hidden members. */
function sessionDragOrder(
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
interface WorkspaceDragState {
  workspaceId: WorkspaceId
  over: { id: WorkspaceId; half: 'before' | 'after' } | null
}

/** In-flight folder-row drag: source folder plus the current insert marker. */
interface FolderDragState {
  folder: string
  over: { key: string; half: 'before' | 'after' } | null
}

/** Resolve an insertion side across a group header row. */
function rowHalf(e: { clientY: number; currentTarget: HTMLElement }): 'before' | 'after' {
  const rect = e.currentTarget.getBoundingClientRect()
  return e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
}

type SessionTreeProps = Pick<
  WorkspaceBrowserProps,
  'useSessionStatus' | 'startSession' | 'open'
  | 'insertWorkspaceBefore' | 't' | 'usePanelInfo'
  | 'useRemoteAccess' | 'useSessionAccess' | 'useWorkspaceAccess'
> & PropsRenderSlots<
  | 'sidebar.workspaces.session.menu.item'
  | 'sidebar.workspaces.session.row.action'
  | 'sidebar.session.row.trailing'
  | 'sidebar.session.row.leading'
  | 'sidebar.session.row.hover'
> & {
  shortcuts: readonly import('@deepseek-ai/dsh-client-shortcuts/client').ShortcutCatalogEntry[]
  /** Always-mounted Session list snapshot. */
  list: SessionListState
  /** Host account home for POSIX hover-path abbreviation. */
  home?: string | undefined
  /** Workspaces in Host group order with browser-projected Session order. */
  workspaces: readonly WorkspaceView[]
  /** Browser-projected order for Sessions outside every Workspace. */
  ungroupedSessionIds: readonly SessionId[]
  /** Whether the current Workspace stream has a complete Host baseline. */
  workspaceReady: boolean
  /** Grouping, ordering, and filter changes replace the view without row motion. */
  animationResetKey: string
  /** Nest Workspaces under their nearest registered ancestors. */
  nestWorkspaces: boolean
  /** Explicit persisted group expansion, including descendants in tree mode. */
  groupExpansion: Readonly<Record<string, boolean>>
  /** Persist one Workspace group's expansion. */
  setGroupExpanded: (key: string, expanded: boolean) => void
  /** Save a drag order and select Manual. */
  setSessionOrder: (accountKey: string, order: readonly SessionId[]) => void
  /** Registry-global pin and archive sets plus the archived-visibility choice. */
  rowState: SessionRowState
  /** Registered secure folders; a Session inside one belongs to the secure zone. */
  folders: readonly string[]
  /** Switch the archived filter back to the default hide-archived view. */
  onLeaveArchivedOnly: () => void
  /** Open the browser-owned rename dialog for a real Workspace group. */
  onRenameRequest: (workspaceId: WorkspaceId, currentTitle: string) => void
  /** Open the browser-owned delete-confirmation dialog for a real Workspace group. */
  onDeleteRequest: (workspaceId: WorkspaceId, currentTitle: string) => void
  /** Open the rename dialog from a row title double-click. */
  onSessionRenameRequest: (sessionId: SessionNode['id'], currentTitle: string) => void
  /** One Session chosen from search that must be exposed and scrolled into view. */
  revealSessionId?: SessionId | undefined
  /** Acknowledge that the chosen Session row has been revealed. */
  onSessionRevealed: (sessionId: SessionId) => void
}

/** The list-empty placeholder — a glyph over the text; the archived-only view names its filter and offers the way back. */
function EmptySessions({ rowState, onLeaveArchivedOnly, t }: Pick<SessionTreeProps, 'rowState' | 'onLeaveArchivedOnly' | 't'>) {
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

/** The scrolling session tree; unmounting drops the sessions subscription and the session watermarks. */
function SessionTree({
  list, useSessionStatus, startSession, open, workspaces, ungroupedSessionIds,
  rowState, onLeaveArchivedOnly,
  workspaceReady, animationResetKey, usePanelInfo, useRemoteAccess, useSessionAccess, useWorkspaceAccess,
  onRenameRequest, onDeleteRequest, onSessionRenameRequest,
  renderSlot,
  insertWorkspaceBefore,
  nestWorkspaces, groupExpansion, setGroupExpanded,
  setSessionOrder, home, t, folders,
  revealSessionId, onSessionRevealed, shortcuts,
}: SessionTreeProps) {
  const panelActive = usePanelInfo(info => info.activePanelId !== null)
  const statuses = useSessionStatus(s => s)
  const current = panelActive
    ? undefined
    : Object.values(list.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const revealGroup = revealSessionId === undefined || !workspaceReady
    ? undefined
    : owningGroupKey(workspaces, revealSessionId)
  // Per-group raised watermarks; an absent key means the base watermark.
  const [storedWatermarks, setStoredWatermarks] = useState<Readonly<Record<string, number>>>({})
  // Advances on user-driven watermark changes so AnimatedRows settles them; automatic raises animate.
  const [watermarkMotionKey, setWatermarkMotionKey] = useState(0)
  // Transient drag marker state; the selected mode owns the resulting order.
  const [drag, setDrag] = useState<DragState | null>(null)
  const sessionDropCommitted = useRef(false)
  const [workspaceDrag, setWorkspaceDrag] = useState<WorkspaceDragState | null>(null)
  const workspaceDropCommitted = useRef(false)
  const nativeDragActive = drag !== null || workspaceDrag !== null
  useNativeDragAcceptance(nativeDragActive)
  const currentGroup = current === undefined || !workspaceReady
    ? undefined
    : owningGroupKey(workspaces, current)
  useEffect(() => {
    if (current === undefined || currentGroup === undefined || Object.hasOwn(groupExpansion, currentGroup)) return
    setGroupExpanded(currentGroup, true)
  }, [current, currentGroup, setGroupExpanded, groupExpansion])
  const parents = useMemo(() => {
    if (!nestWorkspaces) return new Map<string, WorkspaceId | undefined>()
    const keysByPath = new Map(workspaces.map(workspace => [workspace.path, workspace.workspaceId]))
    const paths = [...keysByPath.keys()]
    return new Map<string, WorkspaceId | undefined>(workspaces.map((workspace) => {
      const path = owningParentFolder(workspace.path, paths)
      return [workspace.workspaceId, path === undefined ? undefined : keysByPath.get(path)]
    }))
  }, [nestWorkspaces, workspaces])
  const currentAncestors = useMemo(() => {
    const keys = new Set<string>()
    for (let key = currentGroup === undefined ? undefined : parents.get(currentGroup); key !== undefined; key = parents.get(key)) {
      keys.add(key)
    }
    return keys
  }, [currentGroup, parents])
  const expandedGroups = useMemo(() => {
    const ancestorKeys = new Set<string | undefined>(parents.values())
    return [...workspaces.map(workspace => workspace.workspaceId), UNGROUPED_KEY]
      .filter(key => groupExpansion[key] ?? ancestorKeys.has(key))
  }, [groupExpansion, parents, workspaces])
  const groups = useMemo(
    () => deriveGroups(list, workspaces, rowState, statuses, {
      expandedGroups,
      ungroupedOrder: ungroupedSessionIds,
    }, folders),
    [list, workspaces, rowState, statuses, expandedGroups, ungroupedSessionIds, folders],
  )
  useEffect(() => {
    for (let key = revealGroup; key !== undefined; key = parents.get(key)) {
      if (groupExpansion[key] === false || (key === revealGroup && groupExpansion[key] !== true)) {
        setGroupExpanded(key, true)
      }
    }
  }, [groupExpansion, parents, revealGroup, setGroupExpanded])
  const baselines = new Map(groups.map(group => [group.key, Math.max(SESSION_WATERMARK_BASE, requiredWatermark(
    group.sessions,
    current,
    group.key === revealGroup ? revealSessionId : undefined,
  ))]))
  const foldedKeys = new Set(groups.filter(group => !group.expanded).map(group => group.key))
  const underFoldedAncestor = (key: string): boolean => {
    for (let owner = parents.get(key); owner !== undefined; owner = parents.get(owner)) {
      if (foldedKeys.has(owner)) return true
    }
    return false
  }
  // A group hidden by a folded ancestor keeps its own expansion and rows but must not raise its watermark.
  const requiredWatermarks = new Map([...baselines].filter(([key]) => !underFoldedAncestor(key)))
  const sessionWatermarks = raiseWatermarks(storedWatermarks, requiredWatermarks)
  // Raising during render keeps the watermark monotonic without committing a lower frame first.
  if (sessionWatermarks !== storedWatermarks) setStoredWatermarks(marks => raiseWatermarks(marks, requiredWatermarks))
  const dropWatermarks = (drop: (key: string) => boolean): void => {
    if (!Object.keys(storedWatermarks).some(drop)) return
    setStoredWatermarks(marks => Object.fromEntries(Object.entries(marks).filter(([key]) => !drop(key))))
    setWatermarkMotionKey(key => key + 1)
  }
  const withinGroup = (key: string, root: string): boolean => {
    for (let owner: string | undefined = key; owner !== undefined; owner = parents.get(owner)) {
      if (owner === root) return true
    }
    return false
  }
  const now = Date.now()
  const commitSessionDrag = (activeDrag: DragState, over: NonNullable<DragState['over']>): void => {
    if (sessionDropCommitted.current) return
    sessionDropCommitted.current = true
    setDrag(null)
    const group = groups.find(candidate => candidate.key === activeDrag.accountKey)
    if (group === undefined) return
    if (over.id === activeDrag.sessionId) return
    const accountSessionIds = activeDrag.accountKey === UNGROUPED_KEY
      ? ungroupedSessionIds
      : workspaces.find(workspace => workspace.workspaceId === activeDrag.accountKey)?.sessionIds
    if (accountSessionIds === undefined) return
    const renderedSessions = watermarkRows(group.sessions, sessionWatermarks[group.key] ?? SESSION_WATERMARK_BASE).rows
    const nextOrder = sessionDragOrder(accountSessionIds, renderedSessions, activeDrag, over)
    if (nextOrder !== undefined) setSessionOrder(activeDrag.accountKey, nextOrder)
  }
  const commitWorkspaceDrag = (
    activeDrag: WorkspaceDragState,
    over: NonNullable<WorkspaceDragState['over']>,
  ): void => {
    if (workspaceDropCommitted.current) return
    workspaceDropCommitted.current = true
    setWorkspaceDrag(null)
    const owner = parents.get(activeDrag.workspaceId)
    const siblings = workspaces.filter(workspace => parents.get(workspace.workspaceId) === owner)
    const rowIndex = siblings.findIndex(workspace => workspace.workspaceId === over.id)
    if (rowIndex === -1) return
    const anchor = over.half === 'before' ? over.id : siblings[rowIndex + 1]?.workspaceId
    if (anchor === activeDrag.workspaceId) return
    const sourceIndex = siblings.findIndex(workspace => workspace.workspaceId === activeDrag.workspaceId)
    const anchorIndex = anchor === undefined
      ? siblings.length
      : siblings.findIndex(workspace => workspace.workspaceId === anchor)
    if (sourceIndex !== -1 && (anchorIndex === sourceIndex || anchorIndex === sourceIndex + 1)) return
    insertWorkspaceBefore(activeDrag.workspaceId, anchor).catch((reason: unknown) => {
      console.warn('workspace reorder rejected:', reason)
    })
  }
  const childrenByParent = useMemo(() => {
    const rendered = new Set(groups.map(group => group.key))
    const children = new Map<string | undefined, GroupNode[]>()
    for (const group of groups) {
      // The archived-only view drops empty groups, so an ancestor may be
      // absent; nest under the nearest rendered one.
      let parent = parents.get(group.key)
      while (parent !== undefined && !rendered.has(parent)) parent = parents.get(parent)
      const siblings = children.get(parent)
      if (siblings === undefined) children.set(parent, [group])
      else siblings.push(group)
    }
    return children
  }, [groups, parents])
  const rootGroups = childrenByParent.get(undefined) ?? []
  const workspaceDropAtListStart = rootGroups[0]?.workspaceId !== undefined
    && workspaceDrag?.over?.id === rootGroups[0].workspaceId
    && workspaceDrag.over.half === 'before'

  const rowKeys: string[] = groups.length === 0 ? ['empty'] : []
  const renderGroup = (group: GroupNode, depth: number): ReactNode => {
    const workspaceId = group.workspaceId
    const children = childrenByParent.get(group.key) ?? []
    const compatibleDrag = workspaceDrag !== null && parents.get(workspaceDrag.workspaceId) === parents.get(group.key)
    const watermark = sessionWatermarks[group.key] ?? SESSION_WATERMARK_BASE
    const collapsed = watermarkRows(group.sessions, baselines.get(group.key) ?? SESSION_WATERMARK_BASE)
    const visible = watermarkRows(group.sessions, watermark)
    const sessionsExpanded = visible.hiddenCount === 0
    rowKeys.push(`workspace:${group.key}`)
    const childRows = group.expanded ? children.map(child => renderGroup(child, depth + 1)) : []
    const sessions = visible.rows
    for (const node of sessions) rowKeys.push(`session:${node.id}`)
    if (collapsed.hiddenCount > 0) rowKeys.push(`overflow:${group.key}`)
    const workspaceMarker = workspaceId !== undefined && workspaceDrag?.over?.id === workspaceId
      ? workspaceDrag.over.half
      : null
    const workspaceDragProps = workspaceId === undefined ? undefined : {
      start: () => {
        workspaceDropCommitted.current = false
        setWorkspaceDrag({ workspaceId, over: null })
      },
      end: () => {
        if (workspaceDrag?.over !== null && workspaceDrag?.over !== undefined) {
          commitWorkspaceDrag(workspaceDrag, workspaceDrag.over)
        } else {
          setWorkspaceDrag(null)
        }
        workspaceDropCommitted.current = false
      },
    }
    const hoverWorkspace = workspaceId === undefined || !compatibleDrag
      ? undefined
      : (half: 'before' | 'after') => {
        setWorkspaceDrag(active => active === null
          ? active
          : { ...active, over: { id: workspaceId, half } })
      }
    const dropWorkspace = workspaceId === undefined || !compatibleDrag
      ? undefined
      : (half: 'before' | 'after') => {
        commitWorkspaceDrag(workspaceDrag, { id: workspaceId, half })
      }
    return (
    // Group section: header, descendant Workspaces, and own Session rows. The
    // inter-group breathing room is the section's own margin
    // (WorkspaceBrowser.module.css).
      <div
        key={group.key}
        style={{ '--dsh-workspace-indent': `${depth * 12}px` } as CSSProperties}
        className={clsx(
          css.groupSection,
          workspaceMarker === 'before' && css.workspaceDropBefore,
          workspaceMarker === 'after' && css.workspaceDropAfter,
        )}
        onDragOver={workspaceDrag === null
          ? undefined
          : (e) => {
            e.preventDefault()
            if (hoverWorkspace === undefined && parents.get(group.key) !== undefined) return
            e.stopPropagation()
            if (hoverWorkspace === undefined) {
              e.dataTransfer.dropEffect = 'none'
              if (workspaceDrag.over !== null) setWorkspaceDrag({ ...workspaceDrag, over: null })
            } else {
              e.dataTransfer.dropEffect = 'move'
              hoverWorkspace(rowHalf(e))
            }
          }}
        onDrop={workspaceDrag === null
          ? undefined
          : (e) => {
            e.preventDefault()
            if (dropWorkspace === undefined && parents.get(group.key) !== undefined) return
            e.stopPropagation()
            if (dropWorkspace === undefined) {
              workspaceDropCommitted.current = true
              setWorkspaceDrag(null)
            } else {
              dropWorkspace(rowHalf(e))
            }
          }}
      >
        <ProjectRowItem
          newShortcut={shortcuts.find(row => row.id === 'session.new')}
          group={group}
          useRemoteAccess={useRemoteAccess}
          useWorkspaceAccess={useWorkspaceAccess}
          containsCurrentDescendant={currentAncestors.has(group.key)}
          home={home}
          t={t}
          onToggle={() => {
            if (group.expanded) dropWatermarks(key => withinGroup(key, group.key))
            setGroupExpanded(group.key, !group.expanded)
          }}
          onCreate={() => {
            if (group.workspaceId !== undefined) {
              setGroupExpanded(group.key, true)
              startSession(group.workspaceId)
            }
          }}
          drag={workspaceDragProps}
          actions={group.workspaceId === undefined
            ? undefined
            : {
              rename: () => {
              /* v8 ignore next -- narrowing guard: the actions object exists only for real-workspace groups. */
                if (group.workspaceId !== undefined) onRenameRequest(group.workspaceId, group.label)
              },
              delete: () => {
              /* v8 ignore next -- narrowing guard: the actions object exists only for real-workspace groups. */
                if (group.workspaceId !== undefined) onDeleteRequest(group.workspaceId, group.label)
              },
            }}
        />
        {childRows.length > 0 && (
          <div role="group">
            {childRows}
          </div>
        )}
        {sessions.map((node) => {
        // Session drag never leaves its browser-local account, and pinned
        // rows reorder only within their leading pinned block.
          const sameGroupDrag = drag !== null && drag.accountKey === group.key
          const compatibleTarget = sameGroupDrag && drag.pinned === node.pinned
          const normalizeHalf = (half: 'before' | 'after'): 'before' | 'after' =>
            node.blank ? 'after' : half
          const dragProps = {
            start: () => {
              sessionDropCommitted.current = false
              setDrag({ accountKey: group.key, sessionId: node.id, pinned: node.pinned, over: null })
            },
            active: compatibleTarget,
            marker: sameGroupDrag && drag.over?.id === node.id ? drag.over.half : null,
            hover: (half: 'before' | 'after') => {
            /* v8 ignore next -- narrowing guard: Rows gates hover on `active`, which is false while the drag state is null. */
              setDrag(d => (d === null ? d : {
                ...d, over: { id: node.id, half: normalizeHalf(half) },
              }))
            },
            drop: (half: 'before' | 'after') => {
            /* v8 ignore next -- narrowing guard: Rows gates drop on `active`, which is false while the drag state is null. */
              if (drag === null) return
              commitSessionDrag(drag, { id: node.id, half: normalizeHalf(half) })
            },
            end: () => {
              if (drag?.over !== null && drag?.over !== undefined) commitSessionDrag(drag, drag.over)
              else setDrag(null)
              sessionDropCommitted.current = false
            },
          }
          return (
            <SessionNodeItem
              key={node.id}
              node={node}
              currentId={current}
              now={now}
              onOpen={open}
              onRenameRequest={onSessionRenameRequest}
              renderSlot={renderSlot}
              onReveal={node.id === revealSessionId && group.key === revealGroup
                ? () => { onSessionRevealed(node.id) }
                : undefined}
              drag={dragProps}
              home={home}
              useSessionAccess={useSessionAccess}
              t={t}
            />
          )
        })}
        {collapsed.hiddenCount > 0 && (
          <button
            type="button"
            className={css.sessionOverflowButton}
            data-row-key={`overflow:${group.key}`}
            aria-expanded={sessionsExpanded}
            onClick={() => {
              if (sessionsExpanded) {
                dropWatermarks(key => key === group.key)
                return
              }
              setStoredWatermarks(marks => ({
                ...marks,
                [group.key]: visible.hiddenCount <= SESSION_WATERMARK_BASE ? Infinity : watermark + SESSION_WATERMARK_BASE,
              }))
              setWatermarkMotionKey(key => key + 1)
            }}
          >
            {sessionsExpanded
              ? t('sessions.collapse')
              : t('sessions.expand', { n: visible.hiddenCount })}
          </button>
        )}
      </div>
    )
  }

  const groupRows = rootGroups.map(group => renderGroup(group, 0))
  return (
    <HoverCardGroup className={clsx(css.treeBody, css.wide)}>
      {workspaceDropAtListStart && <span className={css.listTopDropIndicator} aria-hidden="true" />}
      <AnimatedRows
        className={clsx(css.list, workspaceDropAtListStart && css.listTopDropActive)}
        role="tree"
        label={t('section.sessions')}
        rowKeys={rowKeys}
        ready={list.phase === 'ready' && workspaceReady && !nativeDragActive}
        resetKey={JSON.stringify([animationResetKey, watermarkMotionKey])}
      >
        {groups.length === 0 && (
          <EmptySessions rowState={rowState} onLeaveArchivedOnly={onLeaveArchivedOnly} t={t} />
        )}
        {groupRows}
      </AnimatedRows>
      <span className={css.fade} />
    </HoverCardGroup>
  )
}

/** Props of the secure zone's folder-grouped list body. */
type SecureZoneTreeProps = Pick<
  WorkspaceBrowserProps,
  'requestSessionRename' | 'open' | 't' | 'usePanelInfo' | 'useSessionAccess'
> & PropsRenderSlots<
  | 'sidebar.workspaces.session.menu.item'
  | 'sidebar.workspaces.session.row.action'
  | 'sidebar.session.row.trailing'
  | 'sidebar.session.row.leading'
  | 'sidebar.session.row.hover'
> & {
  /** Always-mounted Session list snapshot. */
  list: SessionListState
  /** Registered folder paths in display order. */
  folders: readonly string[]
  /** Derived folder groups in render order. */
  groups: readonly SecureFolderNode[]
  /** Registry-global pin and archive sets plus the archived-visibility choice. */
  rowState: SessionRowState
  /** Persist one folder group's expansion. */
  setGroupExpanded: (folderKey: string, expanded: boolean) => void
  /** Save a drag order for one folder group. */
  setSessionOrder: (folderKey: string, order: readonly SessionId[]) => void
  /** Withdraw a registered folder from the zone. */
  onRemoveFolder: (path: string) => void
  /** Move one registered folder beside another; an omitted anchor appends. */
  onReorderFolder: (path: string, beforePath?: string) => void
  /** Start a secure Session whose cwd is a registered folder. */
  onCreateInFolder: (path: string) => void
  /** Start a secure Session in the zone directory. */
  onCreateInZone: () => void
  /** Switch the archived filter back to the default hide-archived view. */
  onLeaveArchivedOnly: () => void
  /** One Session chosen from search that must be exposed and scrolled into view. */
  revealSessionId?: SessionId | undefined
  /** Acknowledge that the chosen Session row has been revealed. */
  onSessionRevealed: (sessionId: SessionId) => void
  /** Host account home for POSIX hover-path abbreviation. */
  home?: string | undefined
  /** Grouping, ordering, and filter changes replace the view without row motion. */
  animationResetKey: string
}

/**
 * The secure zone's folder-grouped body: one expandable header per registered
 * folder with its Sessions nested under it, plus the Ungrouped bucket. It
 * mirrors the Workspace tree's row, watermark, overflow, and drag behavior
 * without Workspace nesting, folder drag, or rename.
 */
function SecureZoneTree({
  list, folders, groups, rowState, useSessionAccess, usePanelInfo,
  open, requestSessionRename, renderSlot, setGroupExpanded, setSessionOrder,
  onRemoveFolder, onReorderFolder, onCreateInFolder, onCreateInZone, onLeaveArchivedOnly,
  revealSessionId, onSessionRevealed, home, t, animationResetKey,
}: SecureZoneTreeProps) {
  const panelActive = usePanelInfo(info => info.activePanelId !== null)
  const current = panelActive
    ? undefined
    : Object.values(list.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const revealGroup = revealSessionId === undefined || list.phase !== 'ready'
    ? undefined
    : folderGroupKey(list.byId[revealSessionId]?.cwd, folders)
  // Per-group raised watermarks; an absent key means the base watermark.
  const [storedWatermarks, setStoredWatermarks] = useState<Readonly<Record<string, number>>>({})
  // Advances on user-driven watermark changes so AnimatedRows settles them; automatic raises animate.
  const [watermarkMotionKey, setWatermarkMotionKey] = useState(0)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [folderDrag, setFolderDrag] = useState<FolderDragState | null>(null)
  const sessionDropCommitted = useRef(false)
  const folderDropCommitted = useRef(false)
  useNativeDragAcceptance(drag !== null || folderDrag !== null)
  useEffect(() => {
    if (revealGroup === undefined) return
    setGroupExpanded(revealGroup, true)
  }, [revealGroup, setGroupExpanded])
  const baselines = new Map(groups.map(group => [group.key, Math.max(SESSION_WATERMARK_BASE, requiredWatermark(
    group.sessions, current, group.key === revealGroup ? revealSessionId : undefined,
  ))]))
  // A folded group renders no rows, so it must not raise its watermark.
  const requiredWatermarks = new Map([...baselines]
    .filter(([key]) => groups.find(group => group.key === key)?.expanded === true))
  const sessionWatermarks = raiseWatermarks(storedWatermarks, requiredWatermarks)
  // Raising during render keeps the watermark monotonic without committing a lower frame first.
  if (sessionWatermarks !== storedWatermarks) setStoredWatermarks(marks => raiseWatermarks(marks, requiredWatermarks))
  const dropWatermarks = (drop: (key: string) => boolean): void => {
    if (!Object.keys(storedWatermarks).some(drop)) return
    setStoredWatermarks(marks => Object.fromEntries(Object.entries(marks).filter(([key]) => !drop(key))))
    setWatermarkMotionKey(key => key + 1)
  }
  const now = Date.now()
  const commitSessionDrag = (activeDrag: DragState, over: NonNullable<DragState['over']>): void => {
    sessionDropCommitted.current = true
    setDrag(null)
    const group = groups.find(candidate => candidate.key === activeDrag.accountKey)
    if (group === undefined) return
    if (over.id === activeDrag.sessionId) return
    const renderedSessions = watermarkRows(group.sessions, sessionWatermarks[group.key] ?? SESSION_WATERMARK_BASE).rows
    const nextOrder = sessionDragOrder(group.memberIds, renderedSessions, activeDrag, over)
    if (nextOrder !== undefined) setSessionOrder(group.key, nextOrder)
  }
  const commitFolderDrag = (activeDrag: FolderDragState, over: NonNullable<FolderDragState['over']>): void => {
    folderDropCommitted.current = true
    setFolderDrag(null)
    const folderGroups = groups.filter(group => group.cwd !== undefined)
    const index = folderGroups.findIndex(group => group.key === over.key)
    if (index === -1) return
    const anchor = over.half === 'before'
      ? folderGroups[index]?.cwd
      : folderGroups[index + 1]?.cwd
    if (anchor === activeDrag.folder) return
    onReorderFolder(activeDrag.folder, anchor)
  }
  const rowKeys: string[] = groups.length === 0 ? ['empty'] : []
  const groupRows = groups.map((group) => {
    const watermark = sessionWatermarks[group.key] ?? SESSION_WATERMARK_BASE
    const collapsed = watermarkRows(group.sessions, baselines.get(group.key) ?? SESSION_WATERMARK_BASE)
    const visible = watermarkRows(group.sessions, watermark)
    const sessionsExpanded = visible.hiddenCount === 0
    rowKeys.push(`secure-dir:${group.key}`)
    for (const node of visible.rows) rowKeys.push(`session:${node.id}`)
    if (collapsed.hiddenCount > 0) rowKeys.push(`overflow:${group.key}`)
    const folderMarker = group.cwd !== undefined && folderDrag?.over?.key === group.key
      ? folderDrag.over.half
      : null
    // A folder row is draggable; the Ungrouped bucket never is. The wiring
    // stays mounted for the whole drag so `end` sees the in-flight state.
    const folderPath = group.cwd
    const folderDragProps = folderPath === undefined
      ? undefined
      : {
        start: () => {
          folderDropCommitted.current = false
          setFolderDrag({ folder: folderPath, over: null })
        },
        end: () => {
          if (folderDrag?.over != null) {
            commitFolderDrag(folderDrag, folderDrag.over)
          } else {
            setFolderDrag(null)
          }
          folderDropCommitted.current = false
        },
      }
    return (
      <div
        key={group.key}
        className={clsx(
          css.groupSection,
          folderMarker === 'before' && css.workspaceDropBefore,
          folderMarker === 'after' && css.workspaceDropAfter,
        )}
        onDragOver={folderDrag === null
          ? undefined
          : (e) => {
            e.preventDefault()
            if (group.cwd === undefined) {
              e.dataTransfer.dropEffect = 'none'
              if (folderDrag.over !== null) setFolderDrag({ ...folderDrag, over: null })
            } else {
              e.dataTransfer.dropEffect = 'move'
              setFolderDrag({ ...folderDrag, over: { key: group.key, half: rowHalf(e) } })
            }
          }}
        onDrop={folderDrag === null
          ? undefined
          : (e) => {
            e.preventDefault()
            if (group.cwd === undefined || folderDrag.over === null) {
              folderDropCommitted.current = true
              setFolderDrag(null)
            } else {
              commitFolderDrag(folderDrag, { key: group.key, half: rowHalf(e) })
            }
          }}
      >
        <SecureFolderRow
          folder={group.cwd}
          expanded={group.expanded}
          onToggle={() => {
            if (group.expanded) dropWatermarks(key => key === group.key)
            setGroupExpanded(group.key, !group.expanded)
          }}
          onRemove={onRemoveFolder}
          onCreate={onCreateInFolder}
          ungroupedCreate={onCreateInZone}
          drag={folderDragProps}
          home={home}
          t={t}
        />
        {visible.rows.map(node => {
          // Session drag never leaves its folder group, and pinned rows reorder
          // only within their leading pinned block.
          const sameGroupDrag = drag !== null && drag.accountKey === group.key
          const compatibleTarget = sameGroupDrag && drag.pinned === node.pinned
          const normalizeHalf = (half: 'before' | 'after'): 'before' | 'after' =>
            node.blank ? 'after' : half
          const dragProps = {
            start: () => {
              sessionDropCommitted.current = false
              setDrag({ accountKey: group.key, sessionId: node.id, pinned: node.pinned, over: null })
            },
            active: compatibleTarget,
            marker: sameGroupDrag && drag.over?.id === node.id ? drag.over.half : null,
            hover: (half: 'before' | 'after') => {
              /* v8 ignore next -- narrowing guard: Rows gates hover on `active`, which is false while the drag state is null. */
              setDrag(d => (d === null ? d : {
                ...d, over: { id: node.id, half: normalizeHalf(half) },
              }))
            },
            drop: (half: 'before' | 'after') => {
              /* v8 ignore next -- narrowing guard: Rows gates drop on `active`, which is false while the drag state is null. */
              if (drag === null) return
              commitSessionDrag(drag, { id: node.id, half: normalizeHalf(half) })
            },
            end: () => {
              if (drag?.over !== null && drag?.over !== undefined) commitSessionDrag(drag, drag.over)
              else setDrag(null)
              sessionDropCommitted.current = false
            },
          }
          return (
            <SessionNodeItem
              key={node.id}
              node={node}
              currentId={current}
              now={now}
              onOpen={open}
              onRenameRequest={requestSessionRename}
              renderSlot={renderSlot}
              onReveal={node.id === revealSessionId && group.key === revealGroup
                ? () => { onSessionRevealed(node.id) }
                : undefined}
              drag={dragProps}
              home={home}
              useSessionAccess={useSessionAccess}
              t={t}
            />
          )
        })}
        {collapsed.hiddenCount > 0 && (
          <button
            type="button"
            className={css.sessionOverflowButton}
            data-row-key={`overflow:${group.key}`}
            aria-expanded={sessionsExpanded}
            onClick={() => {
              if (sessionsExpanded) {
                dropWatermarks(key => key === group.key)
                return
              }
              setStoredWatermarks(marks => ({
                ...marks,
                [group.key]: visible.hiddenCount <= SESSION_WATERMARK_BASE ? Infinity : watermark + SESSION_WATERMARK_BASE,
              }))
              setWatermarkMotionKey(key => key + 1)
            }}
          >
            {sessionsExpanded
              ? t('sessions.collapse')
              : t('sessions.expand', { n: visible.hiddenCount })}
          </button>
        )}
      </div>
    )
  })
  return (
    <HoverCardGroup className={clsx(css.treeBody, css.wide)}>
      <AnimatedRows
        className={clsx(css.list)}
        role="tree"
        label={t('section.sessions')}
        rowKeys={rowKeys}
        ready={list.phase === 'ready' && drag === null && folderDrag === null}
        resetKey={JSON.stringify([animationResetKey, watermarkMotionKey])}
      >
        {groups.length === 0 && (
          <EmptySessions rowState={rowState} onLeaveArchivedOnly={onLeaveArchivedOnly} t={t} />
        )}
        {groupRows}
      </AnimatedRows>
      <span className={css.fade} />
    </HoverCardGroup>
  )
}

/** The flat "In one list" body: every session is one draggable top-level row. */
function FlatList({
  list, sessionIds, rowState, onLeaveArchivedOnly, useSessionStatus, useSessionAccess, open, onSessionRenameRequest,
  usePanelInfo, setSessionOrder, listReady, animationResetKey,
  revealSessionId, onSessionRevealed, renderSlot, home, t,
  includeZoneSessions = false,
  folders,
}: Pick<
  SessionTreeProps,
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

interface RemoteSearchState {
  query: string
  status: 'idle' | 'loading' | 'ready' | 'error'
  items: readonly SessionSearchResultItem[]
  hasMore: boolean
}

/** Flat search body: local metadata matches plus the current Host result page. */
function SearchResults({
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
}: Pick<WorkspaceBrowserProps, 'useSessions' | 'useSessionStatus' | 'open' | 't' | 'usePanelInfo' | 'useSessionAccess'> & {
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
function ZoneList({
  list, sessionIds, rowState, listView,
  useSessions, useSessionStatus, useSessionAccess, usePanelInfo,
  open, searchOpen, onUnarchive, onSessionRenameRequest, onLeaveArchivedOnly, setSessionOrder,
  searchSessions, searchResultLimit, listReady, animationResetKey,
  revealSessionId, onSessionRevealed, renderSlot, workspaces, home, t, folders,
}: {
  list: SessionListState
  sessionIds: readonly SessionId[]
  rowState: SessionRowState
  listView: { orderBy: SessionOrderBy; archivedFilter: ArchivedFilter; query: string }
  useSessions: WorkspaceBrowserProps['useSessions']
  useSessionStatus: WorkspaceBrowserProps['useSessionStatus']
  useSessionAccess: WorkspaceBrowserProps['useSessionAccess']
  usePanelInfo: WorkspaceBrowserProps['usePanelInfo']
  open: (sessionId: SessionId) => void
  /** Open a search-result Session, clearing the query so the list reveals the row. */
  searchOpen: (sessionId: SessionId) => void
  onUnarchive: (sessionId: SessionId) => void
  onSessionRenameRequest: (sessionId: SessionId, currentTitle: string) => void
  onLeaveArchivedOnly: () => void
  setSessionOrder: (accountKey: string, order: readonly SessionId[]) => void
  searchSessions: WorkspaceBrowserProps['searchSessions']
  searchResultLimit: number
  listReady: boolean
  animationResetKey: string
  revealSessionId?: SessionId | undefined
  onSessionRevealed: (sessionId: SessionId) => void
  renderSlot: PropsRenderSlots<
    | 'sidebar.workspaces.session.menu.item'
    | 'sidebar.workspaces.session.row.action'
    | 'sidebar.session.row.trailing'
    | 'sidebar.session.row.leading'
    | 'sidebar.session.row.hover'
  >['renderSlot']
  workspaces: readonly WorkspaceView[]
  home?: string | undefined
  t: WorkspaceBrowserProps['t']
  /** Registered secure folders; a Session inside one belongs to the secure zone. */
  folders?: readonly string[] | undefined
}) {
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

/**
 * Render the browsing region.
 * @param props - composed slot props (shell owner share + store + injected actions).
 * @returns the region element tree.
 */
export function WorkspaceBrowser({
  wide,
  usePanelInfo,
  expandSidebar,
  useSessions,
  useSessionStatus,
  useRemoteAccess,
  useSessionAccess,
  useWorkspaceAccess,
  useWorkspaces,
  useStore,
  actions,
  startSession,
  startZoneSession,
  registerSecureDir,
  removeSecureDir,
  reorderSecureDir,
  startSecureSession,
  open,
  requestSessionRename,
  notifyArchivedNotOpenable,
  renameWorkspace,
  deleteWorkspace,
  insertWorkspaceBefore,
  unarchiveSession,
  createWorkspace,
  searchSessions,
  searchResultLimit,
  useDirectoryFlow,
  useHostInfo,
  useShortcuts,
  useWorkspaceShortcuts,
  useSecureDirs,
  requestSearch,
  requestAddWorkspace,
  closeAddWorkspace,
  setDirectoryBusy,
  renderSlot,
  t,
}: WorkspaceBrowserProps) {
  const home = useHostInfo(info => info.home)
  const shortcuts = useShortcuts(rows => rows)
  const searchShortcut = shortcuts.find(row => row.id === 'session.search')
  const addShortcut = shortcuts.find(row => row.id === 'workspace.add')
  const shortcutState = useWorkspaceShortcuts(state => state)
  // Ordering remains live while the rail or search replaces the list body.
  const list = useSessions(state => state)
  const statuses = useSessionStatus(state => state)
  const storedWorkspaces = useWorkspaces(state => state.items)
  // The resolved name, not `t`, is the memo dependency: the bound seat keeps
  // its identity across a language switch.
  const defaultWorkspaceName = t('workspace.defaultName')
  const workspaces = useMemo(
    () => storedWorkspaces.map(workspace => ({
      ...workspace,
      title: workspaceDisplayTitle(workspace.title, defaultWorkspaceName),
    })),
    [storedWorkspaces, defaultWorkspaceName],
  )
  const workspacePhase = useWorkspaces(state => state.phase)
  const workspaceStreamState = useWorkspaces(state => state.state)
  const archivedSessionIds = useWorkspaces(state => state.archivedSessionIds)
  const pinnedSessionIds = useWorkspaces(state => state.pinnedSessionIds)
  // Live occupancy of this surface's directory-flow hole (the same source the
  // flow reads): a composition without a picking affordance can add nothing.
  const directoryFlowAvailable = useDirectoryFlow(occupied => occupied)
  const groupBy = useStore(s => s.groupBy)
  const orderBy = useStore(s => s.orderBy)
  const zoneExpansion = useStore(s => s.zoneExpansion)
  const zoneListView = useStore(s => s.zoneListView)
  const zoneGroupExpansion = useStore(s => s.zoneGroupExpansion)
  const zoneSessionOrderByAccount = useStore(s => s.zoneSessionOrderByAccount)
  // Zone view state omitted in pre-zone-view snapshots reads as recency order
  // with archived rows hidden, matching each zone's shipped behavior.
  const quickQaListView = zoneListView?.['quick-qa'] ?? { orderBy: 'updated' as const, archivedFilter: 'default' as const, query: '' }
  const secureListView = zoneListView?.secure ?? { orderBy: 'updated' as const, archivedFilter: 'default' as const, query: '' }
  // The secure zone's folder groups and their Sessions replace the list body;
  // a search (or the flat view) restores the shared flat/search body.
  const secureDirs = useSecureDirs(state => state)
  const secureQueryActive = sanitizeSearchQuery(secureListView.query).trim() !== ''
  const secureDirError = secureQueryActive || secureDirs.status !== 'error'
    ? null
    : <div className={css.secureDirsError}>{t('zone.secure.dirsFailed')}</div>
  // Persisted view blobs written before the archived filter existed rehydrate
  // without the field; they read as the default hide-archived view.
  const archivedFilter = useStore(s => s.archivedFilter ?? 'default')
  const groupExpansion = useStore(s => s.groupExpansion)
  const sessionOrderByAccount = useStore(s => s.sessionOrderByAccount)
  // Archived sessions are not openable: the row stays visible under the
  // filter but a click explains instead of navigating.
  const guardedOpen = (sessionId: SessionId): void => {
    if (archivedSessionIds.includes(sessionId)) {
      notifyArchivedNotOpenable()
      return
    }
    open(sessionId)
  }
  const leaveArchivedOnly = (): void => { actions.setArchivedFilter('default') }
  const workspaceReady = workspacePhase === 'ready' && workspaceStreamState !== 'loading'
  const mainSessionId = Object.values(list.byId)
    .find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const currentBlank = mainSessionId !== undefined && list.byId[mainSessionId]?.blank === true
    ? mainSessionId
    : undefined
  const ungroupedMemberIds = useMemo(() => {
    const accounted = new Set(workspaces.flatMap(workspace => workspace.sessionIds))
    return list.ids.filter(id => list.byId[id] !== undefined && !accounted.has(id))
  }, [list, workspaces])
  const orderState = useMemo(
    () => ({ pinnedSessionIds, archivedSessionIds }),
    [archivedSessionIds, pinnedSessionIds],
  )
  const rowState = useMemo<SessionRowState>(
    () => ({ ...orderState, archivedFilter }),
    [orderState, archivedFilter],
  )
  const flatMemberIds = useMemo(() => sessionMemberIds(list, secureDirs.roots), [list, secureDirs.roots])
  const orderedWorkspaces = useMemo(() => workspaces.map((workspace) => {
    const memberIds = workspace.sessionIds
    const baseOrder = orderBy === 'updated'
      ? orderByRecency(memberIds, list.byId)
      : reconcileManualOrder(memberIds, sessionOrderByAccount[workspace.workspaceId], list.byId, orderState)
    return {
      ...workspace,
      sessionIds: pinCurrentBlank(
        baseOrder,
        currentBlank !== undefined && memberIds.includes(currentBlank) ? currentBlank : undefined,
      ),
    }
  }), [currentBlank, list.byId, orderBy, orderState, sessionOrderByAccount, workspaces])
  const orderedUngroupedSessionIds = useMemo(() => {
    const baseOrder = orderBy === 'updated'
      ? orderByRecency(ungroupedMemberIds, list.byId)
      : reconcileManualOrder(ungroupedMemberIds, sessionOrderByAccount[UNGROUPED_KEY], list.byId, orderState)
    return pinCurrentBlank(
      baseOrder,
      currentBlank !== undefined && ungroupedMemberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  }, [currentBlank, list.byId, orderBy, orderState, sessionOrderByAccount, ungroupedMemberIds])
  const orderedFlatSessionIds = useMemo(() => {
    const baseOrder = orderBy === 'updated'
      ? orderByRecency(flatMemberIds, list.byId)
      : reconcileManualOrder(flatMemberIds, sessionOrderByAccount[FLAT_SESSION_ORDER_KEY], list.byId, orderState)
    return pinCurrentBlank(
      baseOrder,
      currentBlank !== undefined && flatMemberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  }, [currentBlank, flatMemberIds, list.byId, orderBy, orderState, sessionOrderByAccount])
  const quickQaMemberIds = useMemo(() => zoneSessionIds(list, 'quick-qa'), [list])
  const secureMemberIds = useMemo(() => zoneSessionIds(list, 'secure', secureDirs.roots), [list, secureDirs.roots])
  const orderedQuickQaSessionIds = useMemo(() => {
    const baseOrder = quickQaListView.orderBy === 'updated'
      ? orderByRecency(quickQaMemberIds, list.byId)
      : reconcileManualOrder(quickQaMemberIds, quickQaListView.manualOrder, list.byId, orderState)
    return pinCurrentBlank(
      baseOrder,
      currentBlank !== undefined && quickQaMemberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  }, [currentBlank, list.byId, orderState, quickQaListView.manualOrder, quickQaListView.orderBy, quickQaMemberIds])
  const orderedSecureSessionIds = useMemo(() => {
    const baseOrder = secureListView.orderBy === 'updated'
      ? orderByRecency(secureMemberIds, list.byId)
      : reconcileManualOrder(secureMemberIds, secureListView.manualOrder, list.byId, orderState)
    return pinCurrentBlank(
      baseOrder,
      currentBlank !== undefined && secureMemberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  }, [currentBlank, list.byId, orderState, secureListView.manualOrder, secureListView.orderBy, secureMemberIds])
  const quickQaRowState = useMemo<SessionRowState>(
    () => ({ ...orderState, archivedFilter: quickQaListView.archivedFilter }),
    [orderState, quickQaListView.archivedFilter],
  )
  const secureRowState = useMemo<SessionRowState>(
    () => ({ ...orderState, archivedFilter: secureListView.archivedFilter }),
    [orderState, secureListView.archivedFilter],
  )
  const secureGroupBy = secureListView.groupBy ?? 'folder'
  const secureFolderGroups = useMemo<SecureFolderGroup[]>(() => {
    const folders = secureDirs.roots
    if (folders.length === 0) return []
    const zoneManual = zoneSessionOrderByAccount?.secure
    return folders.map(folder => {
      const members = secureMemberIds.filter(id => folderGroupKey(list.byId[id]?.cwd, folders) === folder)
      const baseOrder = secureListView.orderBy === 'updated'
        ? orderByRecency(members, list.byId)
        : reconcileManualOrder(members, zoneManual?.[folder] ?? secureListView.manualOrder, list.byId, orderState)
      return {
        path: folder,
        sessionIds: pinCurrentBlank(
          baseOrder,
          currentBlank !== undefined && members.includes(currentBlank) ? currentBlank : undefined,
        ),
      }
    })
  }, [currentBlank, list.byId, orderState, secureDirs.roots, secureListView.manualOrder, secureListView.orderBy, secureMemberIds, zoneSessionOrderByAccount])
  const secureGroups = useMemo(
    () => deriveFolderGroups(list, secureFolderGroups, secureMemberIds, secureRowState, statuses, {
      // The workspace tree's default is expanded; a stored `false` folds one group.
      expandedGroups: [...secureDirs.roots, UNGROUPED_KEY]
        .filter(key => zoneGroupExpansion?.secure?.[key] !== false),
      ...(secureListView.orderBy === 'updated'
        ? {}
        : { ungroupedOrder: zoneSessionOrderByAccount?.secure?.[UNGROUPED_KEY] ?? secureListView.manualOrder }),
    }),
    [list, secureFolderGroups, secureMemberIds, secureRowState, statuses, zoneGroupExpansion, zoneSessionOrderByAccount, secureDirs.roots, secureListView.orderBy, secureListView.manualOrder],
  )
  // The Workspace tree opens the selected Session's group; the secure zone does
  // the same for the folder the current Session runs in, unless it was folded.
  useEffect(() => {
    if (mainSessionId === undefined || secureDirs.status !== 'ready') return
    const key = folderGroupKey(list.byId[mainSessionId]?.cwd, secureDirs.roots)
    if (zoneGroupExpansion?.secure?.[key] !== undefined) return
    actions.setZoneGroupExpanded('secure', key, true)
  }, [actions.setZoneGroupExpanded, list.byId, mainSessionId, secureDirs.roots, secureDirs.status, zoneGroupExpansion])
  const activeSessionOrders = useMemo<Readonly<Record<string, readonly SessionId[]>>>(() => Object.fromEntries([
    ...orderedWorkspaces.map(workspace => [workspace.workspaceId, workspace.sessionIds] as const),
    [UNGROUPED_KEY, orderedUngroupedSessionIds] as const,
    [FLAT_SESSION_ORDER_KEY, orderedFlatSessionIds] as const,
  ]), [orderedFlatSessionIds, orderedUngroupedSessionIds, orderedWorkspaces])
  useEffect(() => {
    if (workspacePhase !== 'ready') return
    actions.retainAccountKeys([
      UNGROUPED_KEY,
      FLAT_SESSION_ORDER_KEY,
      ...workspaces.map(workspace => workspace.workspaceId),
    ])
  }, [actions.retainAccountKeys, workspacePhase, workspaces])
  useEffect(() => {
    if (list.phase !== 'ready' || workspaceReady || orderBy !== 'manual' || currentBlank === undefined) return
    // A first prompt can end blank pinning before the Workspace baseline arrives.
    // Preserve saved members until that baseline can establish departures.
    const changed: Record<string, readonly string[]> = {}
    for (const [key, ids] of Object.entries(activeSessionOrders)) {
      if (key !== FLAT_SESSION_ORDER_KEY && workspacePhase !== 'ready') continue
      const saved = sessionOrderByAccount[key] ?? []
      if (ids[0] !== currentBlank || saved[0] === currentBlank) continue
      changed[key] = [currentBlank, ...saved.filter(id => id !== currentBlank)]
    }
    if (Object.keys(changed).length > 0) actions.syncSessionOrders(changed)
  }, [
    actions.syncSessionOrders,
    activeSessionOrders,
    currentBlank,
    list.phase,
    orderBy,
    sessionOrderByAccount,
    workspacePhase,
    workspaceReady,
  ])
  useEffect(() => {
    if (list.phase !== 'ready' || !workspaceReady || orderBy !== 'manual' || currentBlank === undefined) return
    const moved = Object.entries(activeSessionOrders).some(([key, ids]) =>
      ids[0] === currentBlank && sessionOrderByAccount[key]?.[0] !== currentBlank)
    if (moved) actions.syncSessionOrders(activeSessionOrders)
  }, [
    actions.syncSessionOrders,
    activeSessionOrders,
    currentBlank,
    list.phase,
    orderBy,
    sessionOrderByAccount,
    workspaceReady,
  ])
  const saveSessionOrder = (accountKey: string, order: readonly string[]): void => {
    actions.setSessionOrder(accountKey, order, activeSessionOrders)
  }
  const saveQuickQaSessionOrder = (_accountKey: string, order: readonly SessionId[]): void => {
    actions.setZoneListView('quick-qa', { orderBy: 'manual', manualOrder: order })
  }
  const saveSecureSessionOrder = (_accountKey: string, order: readonly SessionId[]): void => {
    actions.setZoneListView('secure', { orderBy: 'manual', manualOrder: order })
  }
  const leaveZoneArchivedOnly = (zone: 'quick-qa' | 'secure'): void => {
    actions.setZoneListView(zone, { archivedFilter: 'default' })
  }
  // The three sidebar zones (workspace, quick-qa, secure) are mutually
  // exclusive: the store folds the other two whenever one opens.
  const setZoneExpanded = actions.setZoneExpanded
  const zoneExpanded = (zoneKey: string): boolean => zoneExpansion?.[zoneKey] !== false
  // The workspace zone reads as Workspaces unless the flat view collapses every
  // group into one list; the rail icon button shares the same title.
  const workspaceZoneTitle = groupBy === 'flat' ? t('section.sessions') : t('section.workspaces')
  // The query outlives the tree and the input (both wide-only) so collapsing
  // does not silently drop an in-progress filter.
  const [query, setQuery] = useState('')
  const [searchExpanded, setSearchExpanded] = useState(false)
  // The zone search pills are controlled here so an expanded search can hide
  // its sibling view/add actions; a persisted query re-expands on mount.
  const [quickQaSearchExpanded, setQuickQaSearchExpanded] = useState(quickQaListView.query !== '')
  const [secureSearchExpanded, setSecureSearchExpanded] = useState(secureListView.query !== '')
  const [revealSessionId, setRevealSessionId] = useState<SessionId | undefined>(undefined)
  const [zoneReveal, setZoneReveal] = useState<{ zone: 'quick-qa' | 'secure'; sessionId: SessionId } | null>(null)
  const normalizedQuery = sanitizeSearchQuery(query).trim()
  const [remoteSearch, setRemoteSearch] = useState<RemoteSearchState>({
    query: '',
    status: 'idle',
    items: [],
    hasMore: false,
  })
  const searchRoot = useRef<HTMLDivElement | null>(null)
  const searchInput = useRef<HTMLInputElement | null>(null)
  // Section-header ＋ opens the picker menu (same popover in wide and rail
  // states; the menu anchors on this button).
  const wsPickerOpen = shortcutState.addRequested
  const wsPlusRef = useRef<HTMLButtonElement>(null)
  const securePlusRef = useRef<HTMLButtonElement>(null)
  const [addAnchor, setAddAnchor] = useState<'workspace' | 'secure'>('workspace')
  const composingRef = useRef(false)

  const openSearchResult = (sessionId: SessionId): void => {
    if (archivedSessionIds.includes(sessionId)) {
      notifyArchivedNotOpenable()
      return
    }
    setRevealSessionId(sessionId)
    setQuery('')
    setSearchExpanded(false)
    open(sessionId)
  }
  const acknowledgeSessionReveal = (sessionId: SessionId): void => {
    setRevealSessionId(current => current === sessionId ? undefined : current)
  }
  const openZoneSearchResult = (zone: 'quick-qa' | 'secure', sessionId: SessionId): void => {
    if (archivedSessionIds.includes(sessionId)) {
      notifyArchivedNotOpenable()
      return
    }
    actions.setZoneListView(zone, { query: '' })
    if (zone === 'quick-qa') setQuickQaSearchExpanded(false)
    else setSecureSearchExpanded(false)
    setZoneReveal({ zone, sessionId })
    open(sessionId)
  }
  const acknowledgeZoneReveal = (sessionId: SessionId): void => {
    setZoneReveal(current => current?.sessionId === sessionId ? null : current)
  }
  useEffect(() => {
    if (normalizedQuery !== '') setRevealSessionId(undefined)
  }, [normalizedQuery])

  // Rail search = expand + land in the search box: the flag arms before the
  // expand request; once the shell flips wide the input mounts and takes focus.
  const [searchOnExpand, setSearchOnExpand] = useState(false)
  useEffect(() => {
    if (wide && searchOnExpand) {
      const timer = window.setTimeout(() => {
        searchInput.current?.focus({ preventScroll: true })
        setSearchOnExpand(false)
      }, EXPAND_SLIDE_MS)
      return () => { window.clearTimeout(timer) }
    }
  }, [wide, searchOnExpand])
  useEffect(() => {
    if (shortcutState.searchRequest === 0) return
    closeAddWorkspace()
    setSearchExpanded(true)
    if (!wide) {
      setSearchOnExpand(true)
      expandSidebar()
    } else searchInput.current?.focus({ preventScroll: true })
  }, [shortcutState.searchRequest])

  useEffect(() => {
    if (!wide || !searchExpanded || searchOnExpand) return
    searchInput.current?.focus({ preventScroll: true })
  }, [wide, searchExpanded, searchOnExpand])

  // Outside-click dismissal stays off while the rail gesture is in flight
  // (searchOnExpand): the rail click flips the shell wide and mounts this
  // listener during its own dispatch, then keeps bubbling to document with
  // the now-unmounted rail button as its target — outside searchRoot, so the
  // listener would dismiss the search that click just opened.
  useEffect(() => {
    if (!wide || !searchExpanded || searchOnExpand) return
    const onClick = (event: MouseEvent): void => {
      if (!(event.target instanceof Node) || searchRoot.current?.contains(event.target) === true) return
      searchInput.current?.blur()
      if (normalizedQuery !== '') return
      setSearchExpanded(false)
    }
    document.addEventListener('click', onClick)
    return () => { document.removeEventListener('click', onClick) }
  }, [normalizedQuery, wide, searchExpanded, searchOnExpand])

  useEffect(() => {
    if (normalizedQuery === '') {
      setRemoteSearch({ query: '', status: 'idle', items: [], hasMore: false })
      return
    }
    const controller = new AbortController()
    setRemoteSearch({
      query: normalizedQuery,
      status: 'loading',
      items: [],
      hasMore: false,
    })
    const timer = window.setTimeout(() => {
      searchSessions(normalizedQuery, controller.signal).then((result) => {
        if (controller.signal.aborted) return
        setRemoteSearch({
          query: normalizedQuery,
          status: 'ready',
          items: result.items,
          hasMore: result.hasMore,
        })
      }).catch(() => {
        if (controller.signal.aborted) return
        setRemoteSearch({
          query: normalizedQuery,
          status: 'error',
          items: [],
          hasMore: false,
        })
      })
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [normalizedQuery, searchSessions])

  // Rename dialog (browser-owned so it outlives row unmounts during collapse).
  // The stored title decides whether confirming is a real rename; the draft is
  // seeded with the label on screen. They differ for a Workspace still
  // carrying its automatic title, so confirming the prefill pins that name.
  const [renameTarget, setRenameTarget] = useState<{ workspaceId: WorkspaceId; storedTitle: string } | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameError, setRenameError] = useState<string | null>(null)
  const renameTrimmed = renameDraft.trim()
  // Self is excluded by identity, not by title: the draft is seeded with the
  // localized label, which for an automatically titled Workspace equals its
  // own displayed title without being a conflict with itself.
  const renameDuplicate = renameTarget !== null && renameTrimmed !== ''
    && workspaces.some(w => w.workspaceId !== renameTarget.workspaceId && w.title === renameTrimmed)
  const renameBlocked = renaming || renameTrimmed === ''
    || renameTarget === null || renameTrimmed === renameTarget.storedTitle || renameDuplicate
  const closeRename = () => {
    if (renaming) return
    setRenameTarget(null)
    setRenameError(null)
  }
  const confirmRename = () => {
    if (renameBlocked) return
    setRenaming(true)
    setRenameError(null)
    renameWorkspace(renameTarget.workspaceId, renameTrimmed).then(() => {
      setRenaming(false)
      setRenameTarget(null)
    }).catch((reason: unknown) => {
      setRenaming(false)
      setRenameError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  // The search results' restore button; the row actions own the rest of the
  // Session verbs as slot entries.
  const onSessionUnarchive = (sessionId: SessionNode['id']) => {
    unarchiveSession(sessionId).catch((reason: unknown) => {
      console.warn('session unarchive rejected:', reason)
    })
  }

  // Delete dialog is separate from the row so a successful removal can
  // unmount that row without tearing down the in-flight confirmation state.
  const [deleteTarget, setDeleteTarget] = useState<{ workspaceId: WorkspaceId; title: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteCommittedId, setDeleteCommittedId] = useState<WorkspaceId | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  useEffect(() => {
    if (deleteCommittedId === null
      || workspaces.some(workspace => workspace.workspaceId === deleteCommittedId)) return
    setDeleting(false)
    setDeleteCommittedId(null)
    setDeleteTarget(null)
  }, [deleteCommittedId, workspaces])
  const closeDelete = () => {
    if (deleting) return
    setDeleteTarget(null)
    setDeleteError(null)
  }
  const confirmDelete = () => {
    /* v8 ignore next -- the Modal is absent without a target and its button is disabled while deleting. */
    if (deleting || deleteTarget === null) return
    setDeleting(true)
    setDeleteCommittedId(null)
    setDeleteError(null)
    deleteWorkspace(deleteTarget.workspaceId).then(() => {
      // Keep the confirmation pending until this component has rendered the
      // committed list projection without the deleted id. Closing earlier
      // exposes one stale React frame to the next Create Workspace gesture.
      setDeleteCommittedId(deleteTarget.workspaceId)
    }).catch((reason: unknown) => {
      setDeleting(false)
      setDeleteError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  return (
    <div className={clsx(css.root, !wide && css.rail)}>
      <div className={css.zones}>
        {wide && (
          <>
          <AccordionSection
            sectionKey="quick-qa"
            title={t('zone.quickQa')}
            expanded={zoneExpanded('quick-qa')}
            onExpandedChange={(expanded) => { setZoneExpanded('quick-qa', expanded) }}
            newLabel={t('zone.quickQa.new')}
            onNew={() => { startZoneSession('quick-qa') }}
          >
            <div className={css.zoneContent}>
              <div className={css.sectionHeader}>
                <ZoneSearchControl
                  listView={quickQaListView}
                  expanded={quickQaSearchExpanded}
                  setExpanded={setQuickQaSearchExpanded}
                  setQuery={(v) => { actions.setZoneListView('quick-qa', { query: v }) }}
                  t={t}
                />
                <div className={clsx(css.headerActions, quickQaSearchExpanded && css.headerActionsHidden)}>
                  <ZoneViewOptionsMenu
                    orderBy={quickQaListView.orderBy}
                    archivedFilter={quickQaListView.archivedFilter}
                    onOrderPick={(mode) => { actions.setZoneListView('quick-qa', { orderBy: mode }) }}
                    onArchivedFilterPick={(filter) => { actions.setZoneListView('quick-qa', { archivedFilter: filter }) }}
                    t={t}
                  />
                </div>
              </div>
              <div className={css.listArea}>
                <ZoneList
                  list={list}
                  sessionIds={orderedQuickQaSessionIds}
                  rowState={quickQaRowState}
                  listView={quickQaListView}
                  useSessions={useSessions}
                  useSessionStatus={useSessionStatus}
                  useSessionAccess={useSessionAccess}
                  usePanelInfo={usePanelInfo}
                  open={guardedOpen}
                  searchOpen={(sessionId) => { openZoneSearchResult('quick-qa', sessionId) }}
                  onUnarchive={onSessionUnarchive}
                  onSessionRenameRequest={requestSessionRename}
                  onLeaveArchivedOnly={() => { leaveZoneArchivedOnly('quick-qa') }}
                  setSessionOrder={saveQuickQaSessionOrder}
                  searchSessions={searchSessions}
                  searchResultLimit={searchResultLimit}
                  listReady={list.phase === 'ready'}
                  animationResetKey={`quick-qa/${quickQaListView.orderBy}/${quickQaListView.archivedFilter}`}
                  revealSessionId={zoneReveal?.zone === 'quick-qa' ? zoneReveal.sessionId : undefined}
                  onSessionRevealed={acknowledgeZoneReveal}
                  renderSlot={renderSlot}
                  workspaces={workspaces}
                  home={home}
                  t={t}
                />
              </div>
            </div>
          </AccordionSection>
        <AccordionSection
          sectionKey="workspace"
          title={workspaceZoneTitle}
          expanded={zoneExpanded('workspace')}
          onExpandedChange={(expanded) => { setZoneExpanded('workspace', expanded) }}
          newLabel={t('zone.workspace.new')}
          onNew={() => { startSession(undefined, { clearPreviousDraft: false }) }}
        >
        <div className={css.sectionHeader}>
          {wide && (
            <div className={clsx(css.searchSlot, searchExpanded && css.searchSlotExpanded)}>
              <div
                ref={searchRoot}
                className={clsx(css.search, searchExpanded && css.searchExpanded)}
                onClick={() => {
                  closeAddWorkspace()
                  setSearchExpanded(true)
                  searchInput.current?.focus()
                }}
              >
                <Tooltip label={t('search')} shortcutKeys={searchShortcut?.keys} side="bottom" delayMs={500} disabled={searchExpanded}>
                  <button
                    type="button"
                    className={css.searchButton}
                    aria-label={t('search.sessions.aria')}
                    aria-keyshortcuts={searchShortcut?.aria}
                    aria-expanded={searchExpanded}
                    onClick={() => {
                      requestSearch()
                    }}
                  >
                    <IconSearchOutlineRegular size={searchExpanded ? 11 : 14} />
                  </button>
                </Tooltip>
                <input
                  ref={searchInput}
                  className={css.searchInput}
                  type="text"
                  placeholder={t('search.placeholder')}
                  maxLength={SEARCH_QUERY_MAX_CODE_UNITS}
                  value={query}
                  tabIndex={searchExpanded ? 0 : -1}
                  onChange={(e) => { setQuery(sanitizeSearchQuery(e.target.value)) }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return
                    setQuery('')
                    setSearchExpanded(false)
                  }}
                />
                {searchExpanded && (
                  <button
                    type="button"
                    className={css.clearButton}
                    aria-label={t('search.clear')}
                    onClick={(e) => {
                      e.stopPropagation()
                      setQuery('')
                      setSearchExpanded(false)
                    }}
                  >
                    <IconCloseFillRegular />
                  </button>
                )}
              </div>
            </div>
          )}
          <div className={clsx(css.headerActions, wide && searchExpanded && css.headerActionsHidden)}>
            {wide && (
              <ViewOptionsMenu
                groupBy={groupBy}
                orderBy={orderBy}
                archivedFilter={archivedFilter}
                onGroupPick={actions.setGroupBy}
                onOrderPick={(mode) => { actions.setOrderBy(mode, activeSessionOrders) }}
                onArchivedFilterPick={actions.setArchivedFilter}
                t={t}
              />
            )}
            {/* Adding is the button's one action, so a composition with no
                picking affordance has nothing to offer here: the region hides the
                button rather than leaving a dead one in the header. */}
            {directoryFlowAvailable && (
              <Tooltip label={t('workspace.add')} shortcutKeys={addShortcut?.keys} side="bottom" delayMs={500}>
                <button
                  ref={wsPlusRef}
                  type="button"
                  className={css.iconButton}
                  aria-label={t('workspace.add')}
                  aria-keyshortcuts={addShortcut?.aria}
                  onClick={() => {
                    setAddAnchor('workspace')
                    requestAddWorkspace()
                  }}
                >
                  <IconProjectAddOutlineRegular size={16} />
                </button>
              </Tooltip>
            )}
          </div>
        </div>

        {/* Wide session-list seat; scrolls the tree/flat/search overflow. */}
        <div className={css.listArea}>
          {wide && (normalizedQuery !== ''
            ? (
              <SearchResults
                usePanelInfo={usePanelInfo}
                useSessionAccess={useSessionAccess}
                useSessions={useSessions}
                useSessionStatus={useSessionStatus}
                open={openSearchResult}
                onUnarchive={onSessionUnarchive}
                workspaces={workspaces}
                archivedSessionIds={archivedSessionIds}
                archivedFilter={archivedFilter}
                query={normalizedQuery}
                remote={remoteSearch}
                resultLimit={searchResultLimit}
                folders={secureDirs.roots}
                t={t}
              />
            )
            : groupBy === 'flat'
              ? (
                <FlatList
                  useSessionAccess={useSessionAccess}
                  usePanelInfo={usePanelInfo}
                  list={list}
                  sessionIds={orderedFlatSessionIds}
                  rowState={rowState}
                  onLeaveArchivedOnly={leaveArchivedOnly}
                  listReady={list.phase === 'ready' && workspaceReady}
                  animationResetKey={`${groupBy}/${orderBy}/${archivedFilter}`}
                  useSessionStatus={useSessionStatus}
                  open={guardedOpen}
                  onSessionRenameRequest={requestSessionRename}
                  renderSlot={renderSlot}
                  setSessionOrder={saveSessionOrder}
                  revealSessionId={revealSessionId}
                  onSessionRevealed={acknowledgeSessionReveal}
                  home={home}
                  folders={secureDirs.roots}
                  t={t}
                />
              )
              : (
                <SessionTree
                  useRemoteAccess={useRemoteAccess}
                  useSessionAccess={useSessionAccess}
                  useWorkspaceAccess={useWorkspaceAccess}
                  usePanelInfo={usePanelInfo}
                  list={list}
                  shortcuts={shortcuts}
                  useSessionStatus={useSessionStatus}
                  onSessionRenameRequest={requestSessionRename}
                  renderSlot={renderSlot}
                  workspaces={orderedWorkspaces}
                  ungroupedSessionIds={orderedUngroupedSessionIds}
                  workspaceReady={workspaceReady}
                  nestWorkspaces={groupBy === 'workspace-tree'}
                  animationResetKey={`${groupBy}/${orderBy}/${archivedFilter}`}
                  groupExpansion={groupExpansion}
                  setGroupExpanded={actions.setGroupExpanded}
                  setSessionOrder={saveSessionOrder}
                  rowState={rowState}
                  folders={secureDirs.roots}
                  onLeaveArchivedOnly={leaveArchivedOnly}
                  startSession={startSession}
                  open={guardedOpen}
                  insertWorkspaceBefore={insertWorkspaceBefore}
                  revealSessionId={revealSessionId}
                  onSessionRevealed={acknowledgeSessionReveal}
                  home={home}
                  t={t}
                  onRenameRequest={(workspaceId, displayTitle) => {
                    setRenameTarget({
                      workspaceId,
                      storedTitle: storedWorkspaces.find(w => w.workspaceId === workspaceId)?.title ?? displayTitle,
                    })
                    setRenameDraft(displayTitle)
                    setRenameError(null)
                  }}
                  onDeleteRequest={(workspaceId, title) => {
                    setDeleteTarget({ workspaceId, title })
                    setDeleteError(null)
                  }}
                />
              ))}
        </div>
        </AccordionSection>

        <AccordionSection
          sectionKey="secure"
          title={t('zone.secure')}
          expanded={zoneExpanded('secure')}
          onExpandedChange={(expanded) => { setZoneExpanded('secure', expanded) }}
          newLabel={t('zone.secure.new')}
          onNew={() => { startZoneSession('secure') }}
        >
          <div className={css.zoneContent}>
            <div className={css.sectionHeader}>
              <ZoneSearchControl
                listView={secureListView}
                expanded={secureSearchExpanded}
                setExpanded={setSecureSearchExpanded}
                setQuery={(v) => { actions.setZoneListView('secure', { query: v }) }}
                t={t}
              />
              <div className={clsx(css.headerActions, secureSearchExpanded && css.headerActionsHidden)}>
                <ZoneViewOptionsMenu
                  groupBy={secureGroupBy}
                  onGroupPick={(mode) => { actions.setZoneListView('secure', { groupBy: mode }) }}
                  orderBy={secureListView.orderBy}
                  archivedFilter={secureListView.archivedFilter}
                  onOrderPick={(mode) => { actions.setZoneListView('secure', { orderBy: mode }) }}
                  onArchivedFilterPick={(filter) => { actions.setZoneListView('secure', { archivedFilter: filter }) }}
                  t={t}
                />
                {/* Adding stays the directory flow's one route; the secure
                    zone reuses the workspace header's affordance, so a
                    composition without a picker hides the dead button. */}
                {directoryFlowAvailable && (
                  <Tooltip label={t('zone.secure.add')} side="bottom" delayMs={500}>
                    <button
                      ref={securePlusRef}
                      type="button"
                      className={css.iconButton}
                      aria-label={t('zone.secure.add')}
                      onClick={() => {
                        setAddAnchor('secure')
                        requestAddWorkspace()
                      }}
                    >
                      <IconProjectAddOutlineRegular size={16} />
                    </button>
                  </Tooltip>
                )}
              </div>
            </div>
            <div className={css.listArea}>
              {secureDirError}
              {secureQueryActive || secureGroupBy === 'flat'
                ? (
                  <ZoneList
                    list={list}
                    sessionIds={orderedSecureSessionIds}
                    rowState={secureRowState}
                    listView={secureListView}
                    useSessions={useSessions}
                    useSessionStatus={useSessionStatus}
                    useSessionAccess={useSessionAccess}
                    usePanelInfo={usePanelInfo}
                    open={guardedOpen}
                    searchOpen={(sessionId) => { openZoneSearchResult('secure', sessionId) }}
                    onUnarchive={onSessionUnarchive}
                    onSessionRenameRequest={requestSessionRename}
                    onLeaveArchivedOnly={() => { leaveZoneArchivedOnly('secure') }}
                    setSessionOrder={saveSecureSessionOrder}
                    searchSessions={searchSessions}
                    searchResultLimit={searchResultLimit}
                    listReady={list.phase === 'ready'}
                    animationResetKey={`secure/${secureListView.orderBy}/${secureListView.archivedFilter}`}
                    revealSessionId={zoneReveal?.zone === 'secure' ? zoneReveal.sessionId : undefined}
                    onSessionRevealed={acknowledgeZoneReveal}
                    renderSlot={renderSlot}
                    workspaces={workspaces}
                    home={home}
                    folders={secureDirs.roots}
                    t={t}
                  />
                )
                : (
                  <SecureZoneTree
                    list={list}
                    folders={secureDirs.roots}
                    groups={secureGroups}
                    rowState={secureRowState}
                    useSessionAccess={useSessionAccess}
                    usePanelInfo={usePanelInfo}
                    open={guardedOpen}
                    requestSessionRename={requestSessionRename}
                    renderSlot={renderSlot}
                    setGroupExpanded={(key, expanded) => { actions.setZoneGroupExpanded('secure', key, expanded) }}
                    setSessionOrder={(key, order) => { actions.setZoneSessionOrder('secure', key, order) }}
                    onRemoveFolder={removeSecureDir}
                    onReorderFolder={reorderSecureDir}
                    onCreateInFolder={startSecureSession}
                    onCreateInZone={() => { startZoneSession('secure') }}
                    onLeaveArchivedOnly={() => { leaveZoneArchivedOnly('secure') }}
                    revealSessionId={zoneReveal?.zone === 'secure' ? zoneReveal.sessionId : undefined}
                    onSessionRevealed={acknowledgeZoneReveal}
                    home={home}
                    t={t}
                    animationResetKey={`secure/${secureListView.orderBy}/${secureListView.archivedFilter}`}
                  />
                )}
            </div>
          </div>
        </AccordionSection>
          </>
        )}
        {!wide && (
          <div className={css.railZones}>
            <Tooltip label={t('zone.quickQa')} delayMs={500}>
              <button
                type="button"
                className={css.iconButton}
                aria-label={t('zone.quickQa')}
                onClick={() => {
                  setZoneExpanded('quick-qa', true)
                  expandSidebar()
                }}
              >
                <IconLeafOutlineRegular size={18} />
              </button>
            </Tooltip>
            <Tooltip label={workspaceZoneTitle} delayMs={500}>
              <button
                type="button"
                className={css.iconButton}
                aria-label={workspaceZoneTitle}
                onClick={() => {
                  setZoneExpanded('workspace', true)
                  expandSidebar()
                }}
              >
                <IconBookOutlineRegular size={18} />
              </button>
            </Tooltip>
            <Tooltip label={t('zone.secure')} delayMs={500}>
              <button
                type="button"
                className={css.iconButton}
                aria-label={t('zone.secure')}
                onClick={() => {
                  setZoneExpanded('secure', true)
                  expandSidebar()
                }}
              >
                <IconLockOutlineRegular size={18} />
              </button>
            </Tooltip>
          </div>
        )}
      </div>

      <WorkspacePickFlow
        t={t}
        open={wsPickerOpen}
        anchorRef={addAnchor === 'secure' ? securePlusRef : wsPlusRef}
        useWorkspaces={useWorkspaces}
        createWorkspace={createWorkspace}
        useDirectoryFlow={useDirectoryFlow}
        renderDirectoryFlow={owner => renderSlot('sidebar.workspaces.directoryFlow', owner)}
        addOnly
        registerOnly={addAnchor === 'secure'}
        onBusyChange={setDirectoryBusy}
        side="right"
        onPick={(workspaceId, path) => {
          closeAddWorkspace()
          // A register-only pick carries no Workspace: the picked directory joins
          // the secure zone instead of opening a Workspace Session.
          if (workspaceId === undefined) {
            void registerSecureDir(path).catch((reason: unknown) => {
              console.warn('secure-zone directory registration failed:', reason)
            })
            return
          }
          startSession(workspaceId, { clearPreviousDraft: false })
        }}
        onClose={() => { closeAddWorkspace() }}
      />

      <Modal
        open={renameTarget !== null}
        onClose={closeRename}
        closeLabel={t('close')}
        title={t('rename.workspace.title')}
        footer={(
          <>
            <Button variant="outline" disabled={renaming} onClick={closeRename}>{t('cancel')}</Button>
            <Button variant="primary" disabled={renameBlocked} onClick={confirmRename}>{t('rename')}</Button>
          </>
        )}
      >
        <input
          className={css.renameInput}
          value={renameDraft}
          aria-label={t('field.workspaceName')}
          data-modal-autofocus
          disabled={renaming}
          onFocus={(e) => { e.target.select() }}
          onChange={(e) => { setRenameDraft(e.target.value); setRenameError(null) }}
          onCompositionStart={() => { composingRef.current = true }}
          onCompositionEnd={() => { composingRef.current = false }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !composingRef.current) {
              e.preventDefault()
              confirmRename()
            }
          }}
        />
        {renameDuplicate && (
          <div className={css.renameError} role="alert">{t('conflict.named', { name: renameTrimmed })}</div>
        )}
        {renameError !== null && <div className={css.renameError} role="alert">{renameError}</div>}
      </Modal>

      <Modal
        open={deleteTarget !== null}
        onClose={closeDelete}
        closeLabel={t('close')}
        title={t('delete.workspace')}
        {...deleteTarget === null
          ? {}
          : { description: t('delete.desc', { name: deleteTarget.title }) }}
        footer={(
          <>
            <Button variant="outline" disabled={deleting} onClick={closeDelete}>{t('cancel')}</Button>
            <Button
              variant="outline"
              className={css.deleteAction}
              disabled={deleting}
              onClick={confirmDelete}
            >
              {t('delete.workspace')}
            </Button>
          </>
        )}
      >
        {deleting && <div className={css.deleteStatus} role="status">{t('delete.pending')}</div>}
        {deleteError !== null && <div className={css.renameError} role="alert">{deleteError}</div>}
      </Modal>
    </div>
  )
}
