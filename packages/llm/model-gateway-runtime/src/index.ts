/**
 * Model-gateway route failover on the agent request-recovery waterfall.
 *
 * The failed route's own provider retry policy bounds attempts and wall-clock
 * time through `dsh-llm-retry`, which must be mounted beside this plugin. This
 * listener only advances the route after every recovery listener has declined
 * the failure, so it never competes with the policy that owns the budget.
 * Route order comes from the model-gateway routing table, scoped to the failing
 * Session's zone: zones differ in which models they may use, so a Session only
 * ever advances through routes authorized for its own zone.
 *
 * @module @deepseek-ai/dsh-model-gateway-runtime
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ModelSelection, RequestErrorAction } from '@deepseek-ai/dsh-agent'
import type { ModelGatewayRouteEntry, ModelGatewaySettings, Zone } from '@deepseek-ai/dsh-model-gateway'
import { compareModelProfiles, type ModelProfile } from '@deepseek-ai/dsh-model-routing'
import z from '@deepseek-ai/schemastery'

export const name = 'model-gateway-failover'
export const inject = ['agents', 'llm']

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
 * Resolve the gateway zone a Session fails over in. Only the two dedicated
 * sidebar zones carry their own boundary; every other value, including the
 * ordinary `null` record, runs the workspace zone.
 * @param zone - the Session's recorded `zone` projection value.
 * @returns the gateway zone whose routing table applies.
 */
function gatewayZoneOf(zone: unknown): Zone {
  return zone === 'quick-qa' || zone === 'secure' ? zone : 'workspace'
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
 * @param localModels - deployment-declared local model ids the secure zone keeps.
 * @returns distinct routes in ranking order.
 */
function failoverChain(
  routing: readonly ModelGatewayRouteEntry[],
  profiles: readonly ModelProfile[],
  zone: Zone,
  localModels: readonly string[],
): GatewayRoute[] {
  // The secure boundary is residency, not level: keep only declared local models
  // so a mis-listed remote route can never outrank the local model.
  const seen = new Set<string>()
  const routes: GatewayRoute[] = []
  for (const entry of routing) {
    if (entry.zone !== zone) continue
    if (zone === 'secure' && !localModels.includes(entry.model)) continue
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
function nextRoute(chain: readonly GatewayRoute[], current: { provider: string; model: string }): GatewayRoute | undefined {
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
 * Install gateway route failover on the agent request-recovery waterfall.
 * @param ctx - plugin context owning the listener.
 * @param config - empty executor config; the routing table owns route order.
 * @returns when the listener is ready.
 */
export async function apply(ctx: Context, config: Config = {}): Promise<void> {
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
  const listener = ctx.on('agent/request-error', async (payload, next) => {
    const downstream = await settleDownstream(next)
    if (downstream.type === 'error') {
      ctx.logger.warn(`model-gateway-failover: downstream recovery failure: %o`, downstream.error)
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
    const chain = failoverChain(settings.routing, settings.profiles, zone, settings.localModels).filter(route => live.has(route.provider))
    const target = nextRoute(chain, current)
    if (target === undefined) return undefined
    const selection: ModelSelection = { provider: target.provider, model: target.model }
    agent.model.select(selection)
    return { kind: 'retry', selection }
  })
  ctx.effect(() => () => listener(), 'model-gateway-failover: request-error listener')
}
