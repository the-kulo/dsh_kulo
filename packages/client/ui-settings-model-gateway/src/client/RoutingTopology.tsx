/** Node-graph canvas for the zone failover topology, styled after ComfyUI. */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import {
  Button, IconFullscreenOutlineRegular, IconPlusOutlineRegular, IconRefreshOutlineRegular,
  Menu, Tag, Tooltip, type TagTone,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  GatewayLevel, GatewayModelProfile, GatewayRouteEntry, GatewayZone, GatewayPool, ModelGatewayCardState,
} from './model-gateway-card-controller.ts'
import { ZONE_OPTIONS, compareProfiles, poolColor, resolveGatewayPool } from './model-gateway-card-controller.ts'
import type { ModelGatewayLocaleKey, ModelGatewayTranslate } from './locales.ts'
import css from './ModelGatewaySection.module.css'

/** Level badge palette: ascending tone from weakest to strongest. */
const LEVEL_TONE: Record<GatewayLevel, TagTone> = {
  1: 'neutral',
  2: 'info',
  3: 'info',
  4: 'warning',
  5: 'warning',
}

/** Level accent: idle gray, brand blue, then success green as the tier rises. */
const LEVEL_COLOR: Record<GatewayLevel, string> = {
  1: 'var(--dsw-alias-state-idle-primary)',
  2: 'var(--dsw-alias-state-business-primary)',
  3: 'var(--dsw-alias-state-business-primary)',
  4: 'var(--dsw-alias-state-success-primary)',
  5: 'var(--dsw-alias-state-success-primary)',
}

/** Zone accent: each zone owns one hue so its wires stay traceable. */
const ZONE_COLOR: Record<GatewayZone, string> = {
  'quick-qa': 'var(--dsw-alias-state-success-primary)',
  'workspace': 'var(--dsw-alias-state-business-primary)',
}

const REQUEST_ACCENT = 'var(--dsw-alias-state-idle-primary)'

/* Canvas metrics. Node heights are derived from content so the auto layout can
   place ports and wires without measuring the DOM. */
const NODE_WIDTH = 224
const REQUEST_WIDTH = 148
const COLUMN_GAP = 88
const ROW_GAP = 16
const PAD = 24
const PORT_RADIUS = 5
const PORT_GAP = 20
const ROUTE_HEADER = 28
const ROUTE_ROW = 18
const ROUTE_PAD = 6
/* One row each for the provider line and the per-zone rank chips, plus a second
   chip line so a route serving every zone never clips. */
const ROUTE_HEIGHT = ROUTE_HEADER + ROUTE_PAD + ROUTE_ROW + 4 + ROUTE_ROW * 2 + 4 + ROUTE_PAD
const REQUEST_HEIGHT = 44
const ZONE_HEADER = 28
const ZONE_PORT_TOP = 22
const MIN_ZOOM = 0.35
const MAX_ZOOM = 2.5

const REQUEST_ID = 'request'

/** Format one token quota for the legend and pool card. */
function formatTokens(tokens: number): string {
  return new Intl.NumberFormat().format(tokens)
}

/** The display name one pool shows, with the unnamed placeholder for an empty name. */
function poolName(pool: GatewayPool, t: ModelGatewayTranslate): string {
  return pool.name === '' ? t('poolUnnamed') : pool.name
}

/** One zone's rank position for one exact route. */
interface RouteOccurrence {
  zone: GatewayZone
  rank: number
  index: number
}

/** A placed node: geometry, local port centers, and its render payload. */
interface LayoutNode {
  id: string
  kind: 'request' | 'zone' | 'route'
  x: number
  y: number
  width: number
  height: number
  accent: string
  portsIn: readonly { x: number; y: number }[]
  portsOut: readonly { x: number; y: number }[]
  route?: {
    provider: string
    model: string
    profile: GatewayModelProfile | undefined
    occurrences: readonly RouteOccurrence[]
  }
  zone?: { zone: GatewayZone; count: number }
}

/** One wire between two ports, resolved to a path only once nodes are placed. */
interface LayoutEdge {
  id: string
  from: string
  fromPort: number
  to: string
  toPort: number
}

interface GraphLayout {
  nodes: readonly LayoutNode[]
  edges: readonly LayoutEdge[]
  worldWidth: number
  worldHeight: number
}

/** One route node in a zone chain, with its table index and dedupe key. */
interface ZoneRouteNode {
  route: GatewayRouteEntry
  profile: GatewayModelProfile | undefined
  index: number
  key: string
}

/**
 * Resolve one zone's route chain: routes scoped to that zone, deduplicated by
 * provider/model so the first table occurrence owns the row, then ordered by the
 * six-dimension profile (level first, then nature, speed, price).
 * @param state - staged card snapshot.
 * @param zone - zone whose chain is resolved.
 * @returns the zone's distinct routes in ranking order.
 */
function zoneChain(state: ModelGatewayCardState, zone: GatewayZone): ZoneRouteNode[] {
  const seen = new Set<string>()
  const ordered: ZoneRouteNode[] = []
  for (const [index, route] of state.routing.entries()) {
    if (route.zone !== zone) continue
    const key = `${route.provider} ${route.model}`
    if (seen.has(key)) continue
    seen.add(key)
    const profile = state.profiles.find(candidate =>
      candidate.provider === route.provider && candidate.model === route.model)
    ordered.push({ route, profile, index, key })
  }
  return ordered.sort((left, right) => {
    const leftProfile = left.profile
    const rightProfile = right.profile
    if (leftProfile === undefined || rightProfile === undefined) {
      // Undeclared profiles sink to the end, preserving table order among them.
      const leftRank = leftProfile === undefined ? 1 : 0
      const rightRank = rightProfile === undefined ? 1 : 0
      return leftRank - rightRank || left.index - right.index
    }
    return compareProfiles(leftProfile, rightProfile) || left.index - right.index
  })
}

/** Zone node height: the header, or the output port span when a zone has many routes. */
function zoneHeight(count: number): number {
  return Math.max(ZONE_HEADER, ZONE_PORT_TOP + (count - 1) * PORT_GAP + 12)
}

/** Locale key naming one zone; every zone has a declared option. */
function zoneKey(zone: GatewayZone): ModelGatewayLocaleKey {
  return ZONE_OPTIONS.find(option => option.value === zone)!.key
}

/**
 * Lay the topology out as a layered graph: the request on the left, the zones in
 * the middle column, and one shared node per exact route on the right. A route
 * used by several zones therefore collects one wire per zone.
 * @param state - staged card snapshot.
 * @returns the nodes, wires, and world size of the auto layout.
 */
function buildLayout(state: ModelGatewayCardState): GraphLayout {
  const chains = ZONE_OPTIONS.map(zone => ({ zone, nodes: zoneChain(state, zone.value) }))
  const routes = new Map<string, {
    provider: string
    model: string
    profile: GatewayModelProfile | undefined
    occurrences: RouteOccurrence[]
  }>()
  for (const { zone, nodes } of chains) {
    nodes.forEach((node, rank) => {
      let entry = routes.get(node.key)
      if (entry === undefined) {
        entry = {
          provider: node.route.provider,
          model: node.route.model,
          profile: node.profile,
          occurrences: [],
        }
        routes.set(node.key, entry)
      }
      entry.occurrences.push({ zone: zone.value, rank: rank + 1, index: node.index })
    })
  }
  const orderedRoutes = [...routes.entries()].map(([key, entry]) => ({ key, ...entry }))
    .sort((left, right) => {
      const leftRank = Math.min(...left.occurrences.map(occurrence => occurrence.rank))
      const rightRank = Math.min(...right.occurrences.map(occurrence => occurrence.rank))
      const level = (right.profile?.level ?? 0) - (left.profile?.level ?? 0)
      return leftRank - rightRank || level
        || (left.provider === right.provider
          ? left.model < right.model ? -1 : left.model > right.model ? 1 : 0
          : left.provider < right.provider ? -1 : 1)
    })

  const requestX = PAD
  const zoneX = PAD + REQUEST_WIDTH + COLUMN_GAP
  const routeX = zoneX + NODE_WIDTH + COLUMN_GAP

  let zoneY = PAD
  const zoneNodes: LayoutNode[] = chains.map(({ zone, nodes }) => {
    const height = zoneHeight(nodes.length)
    const node: LayoutNode = {
      id: `zone:${zone.value}`,
      kind: 'zone',
      x: zoneX,
      y: zoneY,
      width: NODE_WIDTH,
      height,
      accent: ZONE_COLOR[zone.value],
      portsIn: [{ x: 0, y: height / 2 }],
      portsOut: nodes.map((_, port) => ({ x: NODE_WIDTH, y: ZONE_PORT_TOP + port * PORT_GAP })),
      zone: { zone: zone.value, count: nodes.length },
    }
    zoneY += height + ROW_GAP
    return node
  })
  const zonesHeight = zoneY - ROW_GAP

  let routeY = PAD
  const routeKeysWithOutput = new Set<string>()
  for (const { nodes } of chains) {
    for (let i = 0; i + 1 < nodes.length; i++) routeKeysWithOutput.add(nodes[i]!.key)
  }
  const routeNodes: LayoutNode[] = orderedRoutes.map((entry) => {
    const node: LayoutNode = {
      id: `route:${entry.key}`,
      kind: 'route',
      x: routeX,
      y: routeY,
      width: NODE_WIDTH,
      height: ROUTE_HEIGHT,
      accent: LEVEL_COLOR[entry.profile?.level ?? 3],
      portsIn: [{ x: 0, y: ROUTE_HEIGHT / 2 }],
      portsOut: routeKeysWithOutput.has(entry.key) ? [{ x: NODE_WIDTH, y: ROUTE_HEIGHT / 2 }] : [],
      route: entry,
    }
    routeY += ROUTE_HEIGHT + ROW_GAP
    return node
  })
  const routesHeight = routeY - ROW_GAP

  const requestNode: LayoutNode = {
    id: REQUEST_ID,
    kind: 'request',
    x: requestX,
    y: PAD + Math.max(0, zonesHeight / 2 - REQUEST_HEIGHT / 2),
    width: REQUEST_WIDTH,
    height: REQUEST_HEIGHT,
    accent: REQUEST_ACCENT,
    portsIn: [],
    portsOut: [{ x: REQUEST_WIDTH, y: REQUEST_HEIGHT / 2 }],
  }

  const edges: LayoutEdge[] = []
  const seen = new Set<string>()
  const push = (from: string, to: string) => {
    if (seen.has(`${from}->${to}`)) return
    seen.add(`${from}->${to}`)
    edges.push({ id: `${from}->${to}`, from, fromPort: 0, to, toPort: 0 })
  }
  for (const { zone, nodes } of chains) {
    const zoneId = `zone:${zone.value}`
    push(REQUEST_ID, zoneId)
    nodes.forEach((node, rank) => {
      push(rank === 0 ? zoneId : `route:${nodes[rank - 1]!.key}`, `route:${node.key}`)
    })
  }

  return {
    nodes: [requestNode, ...zoneNodes, ...routeNodes],
    edges,
    worldWidth: routeX + NODE_WIDTH + PAD,
    worldHeight: Math.max(zonesHeight, routesHeight) + PAD,
  }
}

/** Cubic bezier between two port centers, sagging horizontally like a canvas wire. */
function wirePath(x1: number, y1: number, x2: number, y2: number): string {
  const reach = Math.max(36, Math.abs(x2 - x1) * 0.5)
  return `M ${x1} ${y1} C ${x1 + reach} ${y1}, ${x2 - reach} ${y2}, ${x2} ${y2}`
}

/** Props for the routing topology canvas. */
export interface RoutingTopologyProps {
  state: ModelGatewayCardState
  t: ModelGatewayTranslate
  disabled: boolean
  onEdit: (index: number) => void
  onAdd: (zone: GatewayZone) => void
}

/**
 * Render the failover topology as a pannable, zoomable node canvas: one request
 * node wires to every zone, each zone walks its ranked chain, and a route shared
 * by several zones is one node collecting one wire per zone. Nodes are placed by
 * the layered auto layout and can then be dragged by their header.
 * @param props - staged card snapshot, locale, and the route editor entry points.
 * @returns the topology canvas.
 */
export function RoutingTopology(props: RoutingTopologyProps) {
  const { state, t, disabled, onEdit, onAdd } = props
  const graph = useMemo(() => buildLayout(state), [state])
  const nodeById = useMemo(() => new Map(graph.nodes.map(node => [node.id, node])), [graph])
  const [overrides, setOverrides] = useState<Readonly<Record<string, { x: number; y: number }>>>({})
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [picker, setPicker] = useState<string | null>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    id: string
    pointerId: number
    startX: number
    startY: number
    baseX: number
    baseY: number
  } | null>(null)
  const nodeEls = useRef(new Map<string, HTMLElement>())
  /** Element of the node whose zone picker is open; anchors the portaled menu. */
  const pickerAnchorRef = useRef<HTMLElement | null>(null)

  /** Effective node positions: the auto layout with the user's drags applied. */
  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>()
    for (const node of graph.nodes) map.set(node.id, overrides[node.id] ?? { x: node.x, y: node.y })
    return map
  }, [graph, overrides])

  /** The pool each route belongs to, resolved from the live pool table. */
  const poolByRoute = useMemo(() => {
    const map = new Map<string, GatewayPool | undefined>()
    for (const node of graph.nodes) {
      if (node.kind !== 'route' || node.route === undefined) continue
      if (!map.has(node.id)) map.set(node.id, resolveGatewayPool(state.pools, node.route.model))
    }
    return map
  }, [graph, state.pools])

  const wires = useMemo(() => graph.edges.map((edge) => {
    const from = nodeById.get(edge.from)!
    const to = nodeById.get(edge.to)!
    const fromPort = from.portsOut[edge.fromPort]!
    const toPort = to.portsIn[edge.toPort]!
    const fromAt = positions.get(edge.from)!
    const toAt = positions.get(edge.to)!
    return {
      id: edge.id,
      d: wirePath(fromAt.x + fromPort.x, fromAt.y + fromPort.y, toAt.x + toPort.x, toAt.y + toPort.y),
      color: from.accent,
    }
  }), [graph, nodeById, positions])

  const fit = (): void => {
    const viewport = viewportRef.current
    if (viewport === null) return
    const k = Math.min(
      (viewport.clientWidth - PAD * 2) / graph.worldWidth,
      (viewport.clientHeight - PAD * 2) / graph.worldHeight,
      1,
    )
    const scale = Math.max(MIN_ZOOM, k)
    setView({
      k: scale,
      x: (viewport.clientWidth - graph.worldWidth * scale) / 2,
      y: (viewport.clientHeight - graph.worldHeight * scale) / 2,
    })
  }

  // Fit once the viewport has its real size, and again whenever the layout grows.
  useEffect(fit, [graph.worldWidth, graph.worldHeight])

  // React binds wheel as passive, so the canvas attaches its own listener to be
  // able to zoom instead of scrolling the page.
  useEffect(() => {
    const viewport = viewportRef.current
    if (viewport === null) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = viewport.getBoundingClientRect()
      const centerX = event.clientX - rect.left
      const centerY = event.clientY - rect.top
      setView((current) => {
        const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current.k * Math.exp(-event.deltaY * 0.0015)))
        const ratio = k / current.k
        return { k, x: centerX - (centerX - current.x) * ratio, y: centerY - (centerY - current.y) * ratio }
      })
    }
    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => { viewport.removeEventListener('wheel', onWheel) }
  }, [])

  const zoomTo = (next: number): void => {
    const viewport = viewportRef.current
    if (viewport === null) return
    const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
    const centerX = viewport.clientWidth / 2
    const centerY = viewport.clientHeight / 2
    setView((current) => {
      const ratio = k / current.k
      return { k, x: centerX - (centerX - current.x) * ratio, y: centerY - (centerY - current.y) * ratio }
    })
  }

  /** Track a node drag started on its header; the header is the drag handle so a
      click on the body never fights the gesture. */
  function onHeaderPointerDown(event: ReactPointerEvent, node: LayoutNode): void {
    if (disabled || event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const at = positions.get(node.id)!
    dragRef.current = {
      id: node.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseX: at.x,
      baseY: at.y,
    }
  }

  function onHeaderPointerMove(event: ReactPointerEvent): void {
    const drag = dragRef.current
    if (drag === null || event.pointerId !== drag.pointerId) return
    const scale = view.k
    setOverrides(current => ({
      ...current,
      [drag.id]: {
        x: drag.baseX + (event.clientX - drag.startX) / scale,
        y: drag.baseY + (event.clientY - drag.startY) / scale,
      },
    }))
  }

  function onHeaderPointerUp(event: ReactPointerEvent): void {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
  }

  /** Open the route editor, or a zone picker first when the route is shared. */
  function activate(node: LayoutNode): void {
    const occurrences = node.route?.occurrences ?? []
    if (occurrences.length <= 1) {
      onEdit(occurrences[0]?.index ?? 0)
      return
    }
    pickerAnchorRef.current = nodeEls.current.get(node.id) ?? null
    setPicker(node.id)
  }

  const pickerNode = picker === null ? undefined : nodeById.get(picker)
  const pickerItems = pickerNode?.route?.occurrences.map(occurrence => ({
    id: occurrence.zone,
    label: t('routeZoneRank', { rank: occurrence.rank, zone: t(ZONE_OPTIONS.find(option => option.value === occurrence.zone)!.key) }),
  })) ?? []

  return (
    <div className={css.board}>
      <div className={css.toolbar} role="toolbar">
        <Tooltip label={t('zoomOut')} side="top">
          <span className={css.toolbarControl}>
            <Button size="sm" className={css.toolbarButton} aria-label={t('zoomOut')}
              disabled={view.k <= MIN_ZOOM}
              onMouseDown={(event) => { event.preventDefault() }}
              onClick={() => { zoomTo(Math.round((view.k - 0.15) * 100) / 100) }}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M2 8h12" fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </Button>
          </span>
        </Tooltip>
        <span className={css.zoomValue}>{t('zoomValue', { percent: Math.round(view.k * 100) })}</span>
        <Tooltip label={t('zoomIn')} side="top">
          <span className={css.toolbarControl}>
            <Button size="sm" className={css.toolbarButton} aria-label={t('zoomIn')}
              disabled={view.k >= MAX_ZOOM}
              onMouseDown={(event) => { event.preventDefault() }}
              onClick={() => { zoomTo(Math.round((view.k + 0.15) * 100) / 100) }}>
              <IconPlusOutlineRegular size={14} />
            </Button>
          </span>
        </Tooltip>
        <span className={css.toolbarDivider} />
        <Button size="sm" variant="ghost" className={css.toolbarAction} onClick={fit}>
          <IconFullscreenOutlineRegular size={14} /> {t('canvasFit')}
        </Button>
        <Button size="sm" variant="ghost" className={css.toolbarAction}
          onClick={() => { setOverrides({}); fit() }}>
          <IconRefreshOutlineRegular size={14} /> {t('canvasReset')}
        </Button>
      </div>

      {state.pools.length > 0
        ? (
          <div className={css.poolLegend}>
            {state.pools.map(pool => (
              <span className={css.poolLegendItem} key={pool.id}>
                <span
                  className={css.poolSwatch}
                  style={{ background: poolColor(state.pools, pool.id) }}
                />
                <span>{poolName(pool, t)}</span>
                {pool.sticky ? <Tag tone="info">{t('poolStickyBadge')}</Tag> : null}
                <span className={css.poolLegendMeta}>
                  {pool.dailyQuota === undefined
                    ? t('poolQuotaUnlimited')
                    : t('poolQuotaPerDay', { tokens: formatTokens(pool.dailyQuota) })}
                </span>
              </span>
            ))}
          </div>
        )
        : null}

      <div
        className={css.canvas}
        ref={viewportRef}
        role="group"
        aria-label={t('topologyCanvas')}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          dragRef.current = {
            id: '',
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            baseX: view.x,
            baseY: view.y,
          }
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current
          if (drag === null || event.pointerId !== drag.pointerId) return
          if (drag.id !== '') {
            onHeaderPointerMove(event)
            return
          }
          setView(current => ({
            ...current,
            x: drag.baseX + event.clientX - drag.startX,
            y: drag.baseY + event.clientY - drag.startY,
          }))
        }}
        onPointerUp={onHeaderPointerUp}
        onPointerCancel={onHeaderPointerUp}
      >
        <div
          className={css.world}
          style={{
            width: graph.worldWidth,
            height: graph.worldHeight,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
          }}
        >
          <svg className={css.wires} width={graph.worldWidth} height={graph.worldHeight} aria-hidden="true">
            {wires.map(wire => <path key={wire.id} d={wire.d} fill="none" stroke={wire.color} strokeWidth={2} />)}
          </svg>
          {graph.nodes.map((node) => {
            const at = positions.get(node.id)!
            const shell = {
              left: at.x,
              top: at.y,
              width: node.width,
              height: node.height,
              '--node-accent': node.accent,
            } as CSSProperties
            const bind = (el: HTMLElement | null): void => {
              if (el === null) nodeEls.current.delete(node.id)
              else nodeEls.current.set(node.id, el)
            }
            if (node.kind === 'request') {
              return (
                <div className={css.graphNode} data-node={node.id} key={node.id} ref={bind} style={shell}>
                  <div
                    className={css.nodeHeader}
                    onPointerDown={(event) => { onHeaderPointerDown(event, node) }}
                    onPointerMove={onHeaderPointerMove}
                    onPointerUp={onHeaderPointerUp}
                    onPointerCancel={onHeaderPointerUp}
                  >
                    <span className={css.nodeTitle}>{t('topologySource')}</span>
                  </div>
                  {node.portsOut.map((port, index) => (
                    <span className={css.port} key={index} style={{ left: port.x - PORT_RADIUS, top: port.y - PORT_RADIUS }} />
                  ))}
                </div>
              )
            }
            if (node.kind === 'zone') {
              const zone = node.zone!
              return (
                <div className={css.graphNode} data-node={node.id} key={node.id} ref={bind} style={shell}>
                  <div className={css.nodeHeader}>
                    <span
                      className={css.dragHandle}
                      onPointerDown={(event) => { onHeaderPointerDown(event, node) }}
                      onPointerMove={onHeaderPointerMove}
                      onPointerUp={onHeaderPointerUp}
                      onPointerCancel={onHeaderPointerUp}
                    >
                      <span className={css.zoneDot} />
                      <span className={css.nodeTitle}>{t(zoneKey(zone.zone))}</span>
                      <span className={css.zoneCount}>{zone.count}</span>
                    </span>
                    <Tooltip label={t('routingAdd')} side="top">
                      <span className={css.toolbarControl}>
                        <Button size="sm" className={css.zoneAdd} aria-label={t('routingAdd')}
                          disabled={disabled}
                          onPointerDown={(event) => { event.stopPropagation() }}
                          onMouseDown={(event) => { event.preventDefault() }}
                          onClick={() => { onAdd(zone.zone) }}>
                          <IconPlusOutlineRegular size={12} />
                        </Button>
                      </span>
                    </Tooltip>
                  </div>
                  {node.portsIn.map((port, index) => (
                    <span className={css.port} key={`in${index}`} style={{ left: port.x - PORT_RADIUS, top: port.y - PORT_RADIUS }} />
                  ))}
                  {node.portsOut.map((port, index) => (
                    <span className={css.port} key={`out${index}`} style={{ left: port.x - PORT_RADIUS, top: port.y - PORT_RADIUS }} />
                  ))}
                </div>
              )
            }
            const route = node.route!
            const pool = poolByRoute.get(node.id)
            const ranks = route.occurrences
              .map(occurrence => t('routeZoneRank', {
                rank: occurrence.rank,
                zone: t(zoneKey(occurrence.zone)),
              }))
              .join(', ')
            return (
              <div className={css.graphNode} data-node={node.id} key={node.id} ref={bind} style={shell}>
                <div
                  className={css.nodeHeader}
                  onPointerDown={(event) => { onHeaderPointerDown(event, node) }}
                  onPointerMove={onHeaderPointerMove}
                  onPointerUp={onHeaderPointerUp}
                  onPointerCancel={onHeaderPointerUp}
                >
                  <span className={css.nodeTitle}>{route.model}</span>
                </div>
                <button
                  type="button"
                  className={css.routeBody}
                  disabled={disabled}
                  onPointerDown={(event) => { event.stopPropagation() }}
                  onClick={() => { activate(node) }}
                  aria-label={t('routeNodeLabel', {
                    model: route.model, provider: route.provider, ranks,
                  })}
                >
                  <span className={css.routeRow}>
                    <span className={css.routeProvider}>{route.provider}</span>
                    {pool === undefined
                      ? null
                      : (
                        <span
                          className={pool.sticky ? `${css.poolChip} ${css.poolChipSticky}` : css.poolChip}
                          style={{ '--pool-color': poolColor(state.pools, pool.id) } as CSSProperties}
                        >
                          <span className={css.poolDot} />
                          {poolName(pool, t)}
                        </span>
                      )}
                    {route.profile === undefined
                      ? <Tag tone="neutral">?</Tag>
                      : <Tag tone={LEVEL_TONE[route.profile.level]}>
                        {t(`level${route.profile.level}` as ModelGatewayLocaleKey)}
                      </Tag>}
                  </span>
                  <span className={css.routeRow}>
                    {route.occurrences.map(occurrence => (
                      <span className={css.rankChip} key={occurrence.zone}>
                        <span className={css.rankDot}
                          style={{ background: ZONE_COLOR[occurrence.zone] }} />
                        {t('routeZoneRank', {
                          rank: occurrence.rank,
                          zone: t(zoneKey(occurrence.zone)),
                        })}
                      </span>
                    ))}
                  </span>
                </button>
                {node.portsIn.map((port, index) => (
                  <span className={css.port} key={`in${index}`} style={{ left: port.x - PORT_RADIUS, top: port.y - PORT_RADIUS }} />
                ))}
                {node.portsOut.map((port, index) => (
                  <span className={css.port} key={`out${index}`} style={{ left: port.x - PORT_RADIUS, top: port.y - PORT_RADIUS }} />
                ))}
              </div>
            )
          })}
        </div>
        {state.routing.length === 0
          ? <p className={css.canvasHint}>{t('routingBoardEmpty')}</p>
          : null}
      </div>

      <Menu
        open={picker !== null}
        anchor={null}
        anchorRef={pickerAnchorRef}
        portal
        items={pickerItems}
        onClose={() => { setPicker(null) }}
        onSelect={(zone) => {
          const occurrence = pickerNode?.route?.occurrences.find(item => item.zone === zone)
          setPicker(null)
          if (occurrence !== undefined) onEdit(occurrence.index)
        }}
      />
    </div>
  )
}
