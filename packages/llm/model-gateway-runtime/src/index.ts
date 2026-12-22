/**
 * Model-gateway route failover, sticky-pool binding, and daily-quota
 * routing on the agent request-recovery and step-preparation waterfalls.
 *
 * The failed route's own provider retry policy bounds attempts and wall-clock
 * time through `dsh-llm-retry`, which must be mounted beside this plugin. This
 * listener only advances the route after every recovery listener has declined
 * the failure, so it never competes with the policy that owns the budget.
 * Route order comes from the model-gateway routing table, scoped to the failing
 * Session's zone: zones differ in which models they may use, so a Session only
 * ever advances through routes authorized for its own zone.
 *
 * Model pools add two constraints on top of the zone chain. A Session bound to
 * a sticky pool (it recorded a request on one of the pool's models) stays
 * inside that pool: the pre-step listener redirects a drifting selection back
 * to the pool, and the failover listener never advances outside it. A pool's
 * daily token quota removes its routes from an unbound Session's failover
 * chain once the day's usage reaches the quota; a bound Session keeps its
 * pool even when exhausted, because the sticky rule is the conversation's
 * hard boundary.
 *
 * @module @deepseek-ai/dsh-model-gateway-runtime
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ModelSelection, RequestErrorAction } from '@deepseek-ai/dsh-agent'
import type { ModelGatewayRouteEntry, ModelGatewaySettings, Zone } from '@deepseek-ai/dsh-model-gateway'
import { poolById, resolveModelPool } from '@deepseek-ai/dsh-model-gateway'
import type { ModelGatewayPool } from '@deepseek-ai/dsh-model-gateway'
import { compareModelProfiles, type ModelProfile } from '@deepseek-ai/dsh-model-routing'
import type { Session } from '@deepseek-ai/dsh-session'
import z from '@deepseek-ai/schemastery'
import { decideStickyStep, eligibleRoutes, PoolQuotaLedger, usageTokens } from './policy.ts'

export const name = 'model-gateway-failover'
// Every service this plugin reads at apply time is declared here so activation
// waits for it: reading them with ctx.get inside apply without injecting them
// is a startup race (row order carries no load semantics) and a missing
// service silently disables failover for the whole process lifetime.
export const inject = ['agents', 'llm', 'modelGatewaySettings', 'sessionProjections']

/** This executor has no config; the routing table owns the failover order. */
export type Config = Readonly<Record<string, never>>

/** Runtime schema for {@link Config}. */
export const Config = z.object({}) as unknown as z<Config>

/** One distinct provider/model route in failover order. */
interface GatewayRoute {
  readonly provider: string
  readonly model: string
  readonly order: number
}

/** Minimal structural face of the optional Session projection registry. */
interface SessionZoneSource {
  snapshot(session: unknown, keys?: readonly string[]): { readonly values: Readonly<Record<string, unknown>> }
}

/** One route remembered for a Session, read from its latest `request/header`. */
interface SessionRoute {
  readonly provider: string
  readonly model: string
}

/** Profile used when a route has no declared six-dimension profile. */
const UNDECLARED_LEVEL = 0

/**
 * Failure codes route failover may recover by advancing the chain. Quota codes
 * are included even though the default retry policy treats them as terminal:
 * another route usually means another credential or endpoint.
 */
const SWITCHABLE_CODES: ReadonlySet<string> = new Set([
  'RATE_LIMIT',
  'QUOTA',
  'ACCOUNT_QUOTA',
  'SERVER',
  'TIMEOUT',
  'TRANSPORT',
])

function routeKey(route: { provider: string; model: string }): string {
  return `${route.provider}\u0000${route.model}`
}

function isSameRoute(left: { provider: string; model: string }, right: { provider: string; model: string }): boolean {
  return left.provider === right.provider && left.model === right.model
}

/**
 * Resolve the gateway zone a Session fails over in. Only the quick-answers
 * sidebar zone carries its own routing table; every other recorded value,
 * including the ordinary `null` record and older projection values, runs the
 * workspace table.
 * @param zone - the Session's recorded `zone` projection value.
 * @returns the gateway zone whose routing table applies.
 */
function gatewayZoneOf(zone: unknown): Zone {
  return zone === 'quick-qa' ? zone : 'workspace'
}

/**
 * Read one route's declared profile, or an undeclared baseline that sorts last.
 * @param profiles - configured six-dimension profiles.
 * @param route - route whose profile is read.
 * @returns the profile used for ranking.
 */
function profileOf(profiles: readonly ModelProfile[], route: { provider: string; model: string }): ModelProfile {
  return profiles.find(profile => profile.provider === route.provider && profile.model === route.model)
    ?? { provider: route.provider, model: route.model, level: UNDECLARED_LEVEL as ModelProfile['level'],
      inputModalities: ['text'], natures: [] }
}

/**
 * Deduplicate one zone's routing entries into a stable failover order ranked by
 * the shared six-dimension profile: intelligence level first, then work-nature
 * match, then declared speed, then declared price.
 * @param routing - configured zone routing entries.
 * @param profiles - six-dimension profiles the ranking reads.
 * @param zone - data boundary whose chain is resolved.
 * @returns distinct routes in ranking order.
 */
function failoverChain(
  routing: readonly ModelGatewayRouteEntry[],
  profiles: readonly ModelProfile[],
  zone: Zone,
): GatewayRoute[] {
  const seen = new Set<string>()
  const routes: GatewayRoute[] = []
  for (const entry of routing) {
    if (entry.zone !== zone) continue
    const key = routeKey(entry)
    if (seen.has(key)) continue
    seen.add(key)
    routes.push({ provider: entry.provider, model: entry.model, order: routes.length })
  }
  return routes.sort((left, right) =>
    compareModelProfiles(profileOf(profiles, left), profileOf(profiles, right)) || left.order - right.order)
}

/**
 * Choose the route that follows the current one, or the first route when the
 * current selection is outside the table. The chain never wraps, so a route is
 * not retried after the failover has moved past it.
 * @param chain - failover order.
 * @param current - route that just failed.
 * @returns the next route, or undefined at the end of the chain.
 */
function nextRoute(
  chain: readonly { provider: string; model: string }[],
  current: { provider: string; model: string },
): { provider: string; model: string } | undefined {
  const index = chain.findIndex(route => isSameRoute(route, current))
  const candidates = index === -1 ? chain : chain.slice(index + 1)
  return candidates.find(route => !isSameRoute(route, current))
}

type DownstreamOutcome =
  | { readonly type: 'decision'; readonly decision: RequestErrorAction }
  | { readonly type: 'error'; readonly error: unknown }

async function settleDownstream(next: () => Promise<RequestErrorAction>): Promise<DownstreamOutcome> {
  try {
    return { type: 'decision', decision: await next() }
  } catch (error: unknown) {
    return { type: 'error', error }
  }
}

/**
 * Install gateway route failover, sticky-pool binding, and daily-quota
 * routing on the agent request-recovery and step-preparation waterfalls.
 * @param ctx - plugin context owning the listener.
 * @param config - empty executor config; the routing table owns route order.
 */
export function apply(ctx: Context, config: Config = {}): void {
  const [key] = Object.keys(config)
  if (key !== undefined) throw new Error(`model-gateway-failover: unknown key "${key}"`)
  const gateway = ctx.get('modelGatewaySettings') as { current(): ModelGatewaySettings } | undefined
  if (gateway === undefined) {
    ctx.logger.warn('model-gateway-failover: modelGatewaySettings is not mounted; route failover stays disabled')
    return
  }
  const projections = ctx.get('sessionProjections') as SessionZoneSource | undefined
  if (projections === undefined) {
    ctx.logger.warn('model-gateway-failover: sessionProjections is not mounted; route failover stays disabled')
    return
  }

  // Pool-policy state, owned by this plugin instance: sticky bindings and
  // their one-time history scans, the per-Session route memory the usage
  // ledger attributes tokens through, and the daily quota ledger itself.
  const bindings = new Map<Session['id'], string>()
  const scanned = new Set<Session['id']>()
  const sessionRoutes = new Map<Session['id'], SessionRoute>()
  const ledger = new PoolQuotaLedger()

  /**
   * Scan one Session's durable log for the sticky pool its first recorded
   * request used. The scan runs once per Session per process; the result is
   * cached in {@link bindings}.
   * @param session - Session whose history is read.
   * @param pools - effective pool table.
   * @returns the sticky pool id, or undefined when the log has no such request.
   */
  async function scanStickyBinding(session: Session, pools: readonly ModelGatewayPool[]): Promise<string | undefined> {
    const events = await session.readEvents()
    for (const event of events) {
      if (event.type !== 'request/header') continue
      const pool = resolveModelPool(pools, event.data.header.config.model)
      if (pool !== undefined && pool.sticky) return pool.id
    }
    return undefined
  }

  /**
   * Resolve the sticky pool one Session is bound to, scanning its history on
   * first sight. A binding whose pool disappeared or stopped being sticky is
   * released; the pre-step listener re-forms it from the live selection.
   * @param session - Session whose binding is resolved.
   * @param pools - effective pool table.
   * @returns the bound sticky pool, or undefined when the Session is unbound.
   */
  async function resolveBinding(session: Session, pools: readonly ModelGatewayPool[]): Promise<ModelGatewayPool | undefined> {
    if (pools.length === 0) return undefined
    const id = bindings.get(session.id)
    if (id === undefined) {
      if (scanned.has(session.id)) return undefined
      scanned.add(session.id)
      try {
        const found = await scanStickyBinding(session, pools)
        if (found === undefined) return undefined
        bindings.set(session.id, found)
        return poolById(pools, found)
      } catch (error: unknown) {
        ctx.logger.warn('model-gateway-failover: sticky binding scan failed for session %s: %o', session.id, error)
        return undefined
      }
    }
    const pool = poolById(pools, id)
    if (pool !== undefined && pool.sticky) return pool
    bindings.delete(session.id)
    return undefined
  }

  const listener = ctx.on('agent/request-error', async (payload, next) => {
    const downstream = await settleDownstream(next)
    if (downstream.type === 'error') {
      ctx.logger.warn('model-gateway-failover: downstream recovery failure: %o', downstream.error)
      return undefined
    }
    if (downstream.decision?.kind === 'retry') return downstream.decision
    const { agent, failure } = payload
    if (!SWITCHABLE_CODES.has(failure.code)) return downstream.decision
    const current = agent.model.current()
    if (current === undefined) return undefined
    const settings = gateway.current()
    if (!settings.enabled) return undefined
    const live = new Set(ctx.llm.listProviders().map(provider => provider.id))
    const zone = gatewayZoneOf(projections.snapshot(agent.session, ['zone']).values.zone)
    const chain = failoverChain(settings.routing, settings.profiles, zone).filter(route => live.has(route.provider))
    const bound = await resolveBinding(agent.session, settings.pools)
    const candidates = eligibleRoutes(chain, settings.pools, ledger, new Date(), bound)
    const target = nextRoute(candidates, current)
    if (target === undefined) return undefined
    const selection: ModelSelection = { provider: target.provider, model: target.model }
    agent.model.select(selection)
    return { kind: 'retry', selection }
  })
  ctx.effect(() => () => listener(), 'model-gateway-failover: request-error listener')

  // Sticky-pool enforcement: a prepared step whose Session is bound to a
  // sticky pool must not drift outside it. The redirect records the in-pool
  // route, so the constraint holds from the next step; the drifting request
  // itself was already prepared and cannot be re-routed from this waterfall.
  const stickyListener = ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    const settings = gateway.current()
    if (!settings.enabled || settings.pools.length === 0) return decision
    const { agent, modelSelection } = payload
    const zone = gatewayZoneOf(projections.snapshot(agent.session, ['zone']).values.zone)
    const live = new Set(ctx.llm.listProviders().map(provider => provider.id))
    const chain = failoverChain(settings.routing, settings.profiles, zone)
      .filter(route => live.has(route.provider))
    const bound = await resolveBinding(agent.session, settings.pools)
    const outcome = decideStickyStep(settings.pools, bound, modelSelection, chain)
    if (outcome.formBinding !== undefined) bindings.set(agent.session.id, outcome.formBinding)
    if (outcome.redirect === undefined) {
      if (bound !== undefined) {
        ctx.logger.warn(
          'model-gateway-failover: session %s is bound to sticky pool %s but its zone chain holds no in-pool route; keeping %s',
          agent.session.id, bound.id, modelSelection.model,
        )
      }
      return decision
    }
    if (isSameRoute(outcome.redirect, modelSelection)) return decision
    const selection: ModelSelection = { provider: outcome.redirect.provider, model: outcome.redirect.model }
    agent.model.select(selection)
    ctx.logger.info(
      'model-gateway-failover: session %s drifted to %s outside sticky pool %s; redirected to %s',
      agent.session.id, modelSelection.model, bound?.id, outcome.redirect.model,
    )
    return decision
  })
  ctx.effect(() => () => stickyListener(), 'model-gateway-failover: sticky pre-step listener')

  // Usage accounting: remember each Session's latest request route, charge
  // every reported assistant-message usage to that route's pool, and drop
  // per-Session state when the Session is disposed.
  const sessionListener = ctx.on('session/event', (session, event) => {
    if (event.type === 'request/header') {
      sessionRoutes.set(session.id, {
        provider: event.data.header.config.provider,
        model: event.data.header.config.model,
      })
      return
    }
    if (event.type !== 'assistant/message') return
    const usage = event.data.usage
    if (usage === undefined) return
    const route = sessionRoutes.get(session.id)
    if (route === undefined) return
    const pool = resolveModelPool(gateway.current().pools, route.model)
    if (pool === undefined) return
    ledger.record(pool.id, usageTokens(usage), new Date())
  })
  ctx.effect(() => () => sessionListener(), 'model-gateway-failover: usage accounting listener')

  const disposedListener = ctx.on('session/disposed', (session) => {
    bindings.delete(session.id)
    scanned.delete(session.id)
    sessionRoutes.delete(session.id)
  })
  ctx.effect(() => () => disposedListener(), 'model-gateway-failover: session cleanup listener')
}
