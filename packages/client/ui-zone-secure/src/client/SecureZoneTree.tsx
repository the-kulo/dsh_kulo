/**
 * The secure zone's folder-grouped body: one expandable header per registered
 * folder with its Sessions nested under it, plus the Ungrouped bucket.
 */
import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { AnimatedRows, HoverCardGroup } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { RemoteEndpoint } from '@deepseek-ai/dsh-api-remote-access/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { UsePanelInfo } from '@deepseek-ai/dsh-client-ui-layout/client'
import {
  type DragState, EmptySessions, type FolderDragState, folderGroupKey, raiseWatermarks, requiredWatermark,
  type SecureFolderNode, SecureFolderRow, SESSION_WATERMARK_BASE, SessionNodeItem, sessionDragOrder,
  type SessionRowState, rowHalf, useNativeDragAcceptance, watermarkRows, type ZoneRowRenderSlot,
} from '@deepseek-ai/dsh-client-ui-session-list'
import css from './SecureZone.module.css'

/** Props of the secure zone's folder-grouped list body. */
export type SecureZoneTreeProps = {
  /** Always-mounted Session list snapshot. */
  list: SessionListState
  /** Registered folder paths in display order. */
  folders: readonly string[]
  /** Derived folder groups in render order. */
  groups: readonly SecureFolderNode[]
  /** Registry-global pin and archive sets plus the archived-visibility choice. */
  rowState: SessionRowState
  /** Whether the current Peer may call `action` on one Session. */
  useSessionAccess: (sessionId: SessionId, action: RemoteEndpoint) => boolean
  /** Sidebar panel info (active panel id). */
  usePanelInfo: UsePanelInfo
  /** Open a real Session. */
  open: (sessionId: SessionId) => void
  /** Open the Session rename dialog (a row title double-click). */
  requestSessionRename: (sessionId: SessionId, currentTitle: string) => void
  /** Delegated region render slot. */
  renderSlot: ZoneRowRenderSlot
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
  /** The session-list locale seat. */
  t: PropsLocale<'sessionList'>['t']
}

/**
 * The secure zone's folder-grouped body: one expandable header per registered
 * folder with its Sessions nested under it, plus the Ungrouped bucket. It
 * mirrors the Workspace tree's row, watermark, overflow, and drag behavior
 * without Workspace nesting, folder drag, or rename.
 */
export function SecureZoneTree({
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
