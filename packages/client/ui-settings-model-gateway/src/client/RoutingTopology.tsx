/** Graph board for the zone failover chains ranked by the six dimensions. */

import { Fragment, useMemo } from 'react'
import { IconPlusOutlineRegular, Tag, type TagTone } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  GatewayLevel, GatewayModelProfile, GatewayRouteEntry, GatewayZone, ModelGatewayCardState,
} from './model-gateway-card-controller.ts'
import { ZONE_OPTIONS, compareProfiles } from './model-gateway-card-controller.ts'
import type { ModelGatewayTranslate } from './locales.ts'
import css from './ModelGatewaySection.module.css'

/** Level badge palette: ascending tone from weakest to strongest. */
const LEVEL_TONE: Record<GatewayLevel, TagTone> = {
  1: 'neutral',
  2: 'info',
  3: 'info',
  4: 'warning',
  5: 'warning',
}

const LEVEL_COLOR: Record<GatewayLevel, string> = {
  1: 'var(--dsw-alias-state-neutral-primary)',
  2: 'var(--dsw-alias-state-info-primary)',
  3: 'var(--dsw-alias-state-info-primary)',
  4: 'var(--dsw-alias-state-warning-primary)',
  5: 'var(--dsw-alias-state-warning-primary)',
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

/** Props for the routing topology board. */
export interface RoutingTopologyProps {
  state: ModelGatewayCardState
  t: ModelGatewayTranslate
  disabled: boolean
  onEdit: (index: number) => void
  onAdd: (zone: GatewayZone) => void
}

/**
 * Render the failover graph: one request node fans out to the three zones, and
 * each zone column walks its own chain in ranking order, matching the runtime
 * profile order. Rank badges sit on the connectors so the failover sequence
 * reads top to bottom.
 * @param props - staged card snapshot, locale, and the route editor entry points.
 * @returns the topology board.
 */
export function RoutingTopology(props: RoutingTopologyProps) {
  const { state, t, disabled, onEdit, onAdd } = props
  const chains = useMemo(() => ZONE_OPTIONS.map(zone => ({
    zone,
    nodes: zoneChain(state, zone.value),
  })), [state])
  const reuse = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { nodes } of chains) {
      for (const { key } of nodes) counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [chains])
  return (
    <div className={css.board}>
      <div className={css.topology}>
        <div className={css.sourceRow}>
          <span className={css.source}>{t('topologySource')}</span>
        </div>
        <div className={css.fanout} aria-hidden="true">
          {chains.map(({ zone }) => <span className={css.fanCol} key={zone.value} />)}
        </div>
        <div className={css.lanes}>
          {chains.map(({ zone, nodes }) => (
            <section className={css.lane} key={zone.value}>
              <header className={css.laneHeader}>
                <span className={css.zoneNode}>
                  <span className={css.zoneName}>{t(zone.key)}</span>
                  <span className={css.zoneCount}>{nodes.length}</span>
                </span>
                <button
                  type="button"
                  className={css.laneAdd}
                  disabled={disabled}
                  onClick={() => { onAdd(zone.value) }}
                >
                  <IconPlusOutlineRegular size={14} /> {t('routingAdd')}
                </button>
              </header>
              <div className={css.laneChain}>
                {nodes.length === 0
                  ? <span className={css.hint}>{t('routingBoardEmpty')}</span>
                  : nodes.map(({ route, profile, index, key }, rank) => {
                    const shared = reuse.get(key) ?? 0
                    return (
                      <Fragment key={key}>
                        <span className={css.chainEdge} aria-hidden="true">
                          <span className={css.chainRank}>{rank + 1}</span>
                        </span>
                        <button
                          type="button"
                          className={css.node}
                          style={{ '--route-tier-color': LEVEL_COLOR[profile?.level ?? 3] } as React.CSSProperties}
                          disabled={disabled}
                          onClick={() => { onEdit(index) }}
                          aria-label={t('routeNodeLabel', {
                            model: route.model, provider: route.provider, rank: rank + 1,
                          })}
                        >
                          <span className={css.routeTierDot} />
                          <span className={css.routeModelId}>{route.model}</span>
                          <span className={css.routeProvider}>{route.provider}</span>
                          {profile === undefined
                            ? <Tag tone="neutral">?</Tag>
                            : (
                              <Tag tone={LEVEL_TONE[profile.level]}>
                                {t(`level${profile.level}` as Parameters<ModelGatewayTranslate>[0])}
                              </Tag>
                            )}
                          {shared > 1
                            ? <Tag tone="quiet" className={css.reuseTag}>
                              {t('topologyReuse', { count: shared })}
                            </Tag>
                            : null}
                        </button>
                      </Fragment>
                    )
                  })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
