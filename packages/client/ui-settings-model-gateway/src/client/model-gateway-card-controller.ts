/** Staged editor for the Host-owned model gateway routing configuration. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsFormPathOp, SettingsFormScope, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { ModelGatewayLocaleKey } from './locales.ts'

/** Namespace of the Host-owned model gateway settings. */
export const MODEL_GATEWAY_NS = 'model-gateway-settings'

/** Zone values the routing table accepts. */
export type GatewayZone = 'workspace' | 'quick-qa'

/** Declared relative price tier. */
export type GatewayCostTier = 'free' | 'low' | 'standard' | 'high'

/** Declared relative speed tier. */
export type GatewaySpeedTier = 'fast' | 'balanced' | 'slow'

/** Request modality a route accepts. */
export type GatewayModality = 'text' | 'image'

/** Work nature a route serves. */
export type GatewayNature = 'code' | 'test' | 'research' | 'discussion' | 'sensitive' | 'simple'

/** Intelligence level 1–5; higher wins first. */
export type GatewayLevel = 1 | 2 | 3 | 4 | 5

/** One editable zone → model routing entry. Order comes from the model profile. */
export interface GatewayRouteEntry {
  /** Data-boundary zone this route governs. */
  zone: GatewayZone
  /** Registered LLM provider id. */
  provider: string
  /** Provider-owned exact model id. */
  model: string
}

/** The six routing dimensions for one exact route, edited on this page. */
export interface GatewayModelProfile {
  /** Registered LLM provider id. */
  provider: string
  /** Provider-owned exact model id. */
  model: string
  /** Intelligence level 1–5; higher wins first. */
  level: GatewayLevel
  /** Declared relative price tier; undefined sorts last. */
  cost?: GatewayCostTier | undefined
  /** Declared relative speed tier; undefined sorts last. */
  speed?: GatewaySpeedTier | undefined
  /** Declared context window; undefined uses the live directory value. */
  contextWindow?: number | undefined
  /** Accepted input modalities. */
  inputModalities: GatewayModality[]
  /** Work natures this route serves. */
  natures: GatewayNature[]
}

/** One editable model pool: a named group of models with sticky binding and an optional daily token quota. */
export interface GatewayPool {
  /** Stable pool identity; the runtime binding cache and the editor reference it. */
  id: string
  /** Display name shown on the topology and the pool editor. */
  name: string
  /** Exact model ids belonging to this pool; matched before prefixes. */
  models: string[]
  /** Model id prefixes whose models join this pool when no exact member claims them. */
  prefixes: string[]
  /** Whether a session that used a pool model stays inside the pool afterwards. */
  sticky: boolean
  /** Daily token quota for this pool; absent means unlimited. */
  dailyQuota?: number | undefined
}

/** Settings document stored for the model gateway. */
export interface ModelGatewaySettingsValue {
  /** Whether the gateway routing policy is active. */
  enabled: boolean
  /** User-editable zone → model routing table. */
  routing: GatewayRouteEntry[]
  /** Six-dimension profile per exact route. */
  profiles?: GatewayModelProfile[]
  /** User-editable model pool table. */
  pools?: GatewayPool[]
  /** Deployment default routing table used while the user routing is empty. */
  defaultRouting?: GatewayRouteEntry[]
  /** Deployment default profiles used while the user profiles are empty. */
  defaultProfiles?: GatewayModelProfile[]
  /** Deployment default pool table used while the user pools are empty. */
  defaultPools?: GatewayPool[]
}

/** State rendered by the staged gateway card. */
export interface ModelGatewayCardState extends SettingsFormShell {
  /** Whether the draft enables gateway routing. */
  enabled: boolean
  /** Live routing table rows. */
  routing: readonly GatewayRouteEntry[]
  /** Live six-dimension profiles. */
  profiles: readonly GatewayModelProfile[]
  /** Live model pools, resolved through the user, deployment, and fallback tables. */
  pools: readonly GatewayPool[]
  /** Whether a newer Host revision invalidated the current draft. */
  conflicted: boolean
  /** Live provider ids for the routing provider/model candidate lists. */
  catalogProviders: readonly string[]
  /** Live model ids by provider for the routing candidate lists. */
  catalogModels: ReadonlyMap<string, readonly string[]>
  /** Model-directory request state driving the provider/model candidate dropdowns. */
  catalogStatus: 'idle' | 'loading' | 'ready' | 'error'
}

/** Registration-side face for the model gateway card. */
export interface ModelGatewayCardFace {
  hooks: {
    /** Card snapshot bound by the renderer as useModelGatewayCard. */
    modelGatewayCard: SnapshotStore<ModelGatewayCardState>
  }
  /** Stage the enabled state. */
  toggleEnabled: () => void
  /** Stage the provider field for one routing row. */
  setRouteProvider: (index: number, provider: string) => void
  /** Stage the model field for one routing row. */
  setRouteModel: (index: number, model: string) => void
  /** Stage the zone for one routing row. */
  setRouteZone: (index: number, zone: GatewayZone) => void
  /** Merge one field into a route's profile, creating the profile on first edit. */
  setProfileField: (
    provider: string,
    model: string,
    patch: Partial<Omit<GatewayModelProfile, 'provider' | 'model'>>,
  ) => void
  /** Append a new routing row, optionally pinned to a zone, provider, and model. */
  addRoute: (seed?: { zone?: GatewayZone; provider?: string; model?: string }) => void
  /** Remove one routing row. */
  removeRoute: (index: number) => void
  /** Append a new empty pool to the pool table and return its id, or '' when the stage rejected the edit. */
  addPool: () => string
  /** Merge one field into the pool with the given id. */
  setPoolField: (id: string, patch: Partial<Omit<GatewayPool, 'id'>>) => void
  /** Remove the pool with the given id. */
  removePool: (id: string) => void
  /** Persist all staged fields as one revision-fenced mutation. */
  save: () => void
  /** Drop every staged field. */
  discard: () => void
}

/** Zone options for the dropdown and the route topology lanes. */
export const ZONE_OPTIONS: readonly { value: GatewayZone; key: ModelGatewayLocaleKey }[] = [
  { value: 'quick-qa', key: 'zoneQuickQa' },
  { value: 'workspace', key: 'zoneWorkspace' },
]

/** Cost tier options for the profile editor. */
export const COST_OPTIONS: readonly { value: GatewayCostTier; key: ModelGatewayLocaleKey }[] = [
  { value: 'free', key: 'costFree' },
  { value: 'low', key: 'costLow' },
  { value: 'standard', key: 'costStandard' },
  { value: 'high', key: 'costHigh' },
]

/** Speed tier options for the profile editor. */
export const SPEED_OPTIONS: readonly { value: GatewaySpeedTier; key: ModelGatewayLocaleKey }[] = [
  { value: 'fast', key: 'speedFast' },
  { value: 'balanced', key: 'speedBalanced' },
  { value: 'slow', key: 'speedSlow' },
]

/** Intelligence level options for the profile editor. */
export const LEVEL_OPTIONS: readonly { value: string; key: ModelGatewayLocaleKey }[] = [
  { value: '1', key: 'level1' },
  { value: '2', key: 'level2' },
  { value: '3', key: 'level3' },
  { value: '4', key: 'level4' },
  { value: '5', key: 'level5' },
]

/** Work nature options for the profile editor. */
export const NATURE_OPTIONS: readonly { value: GatewayNature; key: ModelGatewayLocaleKey }[] = [
  { value: 'code', key: 'natureCode' },
  { value: 'test', key: 'natureTest' },
  { value: 'research', key: 'natureResearch' },
  { value: 'discussion', key: 'natureDiscussion' },
  { value: 'sensitive', key: 'natureSensitive' },
  { value: 'simple', key: 'natureSimple' },
]

const COST_RANK: Readonly<Record<GatewayCostTier, number>> = { free: 0, low: 1, standard: 2, high: 3 }
const SPEED_RANK: Readonly<Record<GatewaySpeedTier, number>> = { fast: 0, balanced: 1, slow: 2 }

/** Pool swatch palette: one hue per pool, cycling when more pools are added. */
const POOL_COLORS: readonly string[] = [
  'var(--dsw-alias-state-business-primary)',
  'var(--dsw-alias-state-success-primary)',
  'var(--dsw-alias-state-warn-primary)',
  'var(--dsw-alias-state-error-primary)',
  'var(--dsw-alias-state-done-primary)',
  'var(--dsw-alias-state-idle-primary)',
]

/**
 * Mirror of the Host fallback pool table, shown before any pool is saved so
 * the topology and the pool card describe the pools the runtime already enforces.
 */
const FALLBACK_POOLS: readonly GatewayPool[] = [
  {
    id: 'lkl-internal',
    name: 'LKL 内部',
    models: ['LKL-GLM-5.2-FP8', 'LKL-GLM-5.3', 'LKL-GLM-5.3-Flash', 'LKL-Qwen3.8-27B', 'LKL-Qwen4-35B-A3B'],
    prefixes: [],
    sticky: true,
    dailyQuota: 200_000_000,
  },
  {
    id: 'tc-kimi',
    name: 'TC-Kimi',
    models: ['TC-kimi-k2.7-code', 'TC-kimi-k2.8-preview', 'TC-kimi-k3', 'TC-kimi-k3.1-pro'],
    prefixes: [],
    sticky: false,
    dailyQuota: 5_000_000,
  },
  {
    id: 'lkl-other',
    name: '其他 LKL',
    models: [],
    prefixes: ['LKL-'],
    sticky: false,
    dailyQuota: 200_000_000,
  },
]

/** Comparator mirroring `@deepseek-ai/dsh-model-routing` for topology display. */
export function compareProfiles(left: GatewayModelProfile, right: GatewayModelProfile): number {
  const level = right.level - left.level
  if (level !== 0) return level
  const speed = (left.speed === undefined ? 3 : SPEED_RANK[left.speed]) - (right.speed === undefined ? 3 : SPEED_RANK[right.speed])
  if (speed !== 0) return speed
  const cost = (left.cost === undefined ? 4 : COST_RANK[left.cost]) - (right.cost === undefined ? 4 : COST_RANK[right.cost])
  if (cost !== 0) return cost
  return left.provider === right.provider
    ? left.model < right.model ? -1 : left.model > right.model ? 1 : 0
    : left.provider < right.provider ? -1 : 1
}

/**
 * Resolve the pool one model id belongs to, mirroring the Host resolver for
 * topology display: pools scan in table order, exact membership wins over
 * prefixes inside one pool, and the first claiming pool wins overall.
 * @param pools - the live pool table.
 * @param model - provider-owned exact model id to resolve.
 * @returns the first claiming pool, or undefined when no pool claims the model.
 */
export function resolveGatewayPool(pools: readonly GatewayPool[], model: string): GatewayPool | undefined {
  for (const pool of pools) {
    if (pool.models.includes(model) || pool.prefixes.some(prefix => model.startsWith(prefix))) return pool
  }
  return undefined
}

/**
 * The swatch color one pool owns in the palette, keyed by its table position.
 * @param pools - the live pool table.
 * @param poolId - pool whose color is read.
 * @returns the palette color, or undefined for an unknown pool id.
 */
export function poolColor(pools: readonly GatewayPool[], poolId: string): string | undefined {
  const index = pools.findIndex(pool => pool.id === poolId)
  return index === -1 ? undefined : POOL_COLORS[index % POOL_COLORS.length]
}

/** First catalog provider and its first model for a freshly added route, or empty when the directory is unavailable. */
function catalogFirstRoute(
  providers: readonly string[],
  models: ReadonlyMap<string, readonly string[]>,
): Pick<GatewayRouteEntry, 'provider' | 'model'> {
  const provider = providers[0]
  if (provider === undefined) return { provider: '', model: '' }
  const model = models.get(provider)?.[0]
  return { provider, model: model ?? '' }
}

function routeKey(route: { provider: string; model: string }): string {
  return `${route.provider} ${route.model}`
}

/** Default profile for a route the user has not edited yet. */
function defaultProfile(provider: string, model: string): GatewayModelProfile {
  return { provider, model, level: 3, inputModalities: ['text'], natures: [] }
}

function shallowEqualRouting(left: readonly GatewayRouteEntry[], right: readonly GatewayRouteEntry[]): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    const l = left[i]!
    const r = right[i]!
    if (l.zone !== r.zone || l.provider !== r.provider || l.model !== r.model) return false
  }
  return true
}

function shallowEqualProfiles(left: readonly GatewayModelProfile[], right: readonly GatewayModelProfile[]): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    const l = left[i]!
    const r = right[i]!
    if (l.provider !== r.provider || l.model !== r.model || l.level !== r.level || l.cost !== r.cost
      || l.speed !== r.speed || l.contextWindow !== r.contextWindow
      || l.inputModalities.join() !== r.inputModalities.join() || l.natures.join() !== r.natures.join()) return false
  }
  return true
}

function shallowEqualPools(left: readonly GatewayPool[], right: readonly GatewayPool[]): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    const l = left[i]!
    const r = right[i]!
    if (l.id !== r.id || l.name !== r.name || l.sticky !== r.sticky || l.dailyQuota !== r.dailyQuota
      || l.models.join() !== r.models.join() || l.prefixes.join() !== r.prefixes.join()) return false
  }
  return true
}

/** Bridges the model gateway configuration form onto a staged card. */
export class ModelGatewayCardController {
  private draftEnabled: boolean | undefined
  private draftRouting: GatewayRouteEntry[] | undefined
  private draftProfiles: GatewayModelProfile[] | undefined
  private draftPools: GatewayPool[] | undefined
  private draftRevision: number | undefined
  private saving = false
  private failed = false
  private conflicted = false
  private disposed = false
  private saveGeneration = 0
  private routingEdited = false
  private profilesEdited = false
  private poolsEdited = false
  private readonly store: SnapshotStore<ModelGatewayCardState>
  private readonly unsubscribe: () => void
  private catalogProviders: readonly string[] = []
  private catalogModels = new Map<string, readonly string[]>()
  private catalogGeneration = 0
  private catalogStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle'

  /**
   * @param scope - bound `model-gateway-settings` configuration form.
   * @param ctx - the card plugin's context, whose `remote.session` serves the live model catalog.
   */
  constructor(
    private readonly scope: SettingsFormScope<ModelGatewaySettingsValue>,
    private readonly ctx: ClientContext,
  ) {
    this.store = createSnapshotStore(this.projection())
    this.unsubscribe = scope.subscribe(() => {
      if (!this.saving && this.draftRouting !== undefined
        && this.scope.getSnapshot().revision !== this.draftRevision) {
        if (this.currentEnabled() === this.enabled()
          && shallowEqualRouting(this.currentRouting(), this.desiredRouting())
          && shallowEqualProfiles(this.currentProfiles(), this.desiredProfiles())
          && shallowEqualPools(this.currentPools(), this.desiredPools())) this.clearDraft()
        else this.conflicted = true
      }
      this.publish()
    })
    void this.loadCatalog()
  }

  /** Stop observing settings and suppress late write settlements. */
  dispose(): void {
    this.disposed = true
    this.saveGeneration += 1
    this.catalogGeneration += 1
    this.unsubscribe()
  }

  /** Invalidate and reload model candidates after a Host model input changes. */
  refreshCatalog(): void {
    if (this.disposed) return
    this.catalogGeneration += 1
    this.catalogStatus = 'idle'
    void this.loadCatalog()
  }

  private async loadCatalog(): Promise<void> {
    if (this.disposed || this.catalogStatus === 'loading') return
    const generation = this.catalogGeneration
    this.catalogStatus = 'loading'
    this.publish()
    const response = await this.ctx.remote.models.catalog()
    if (generation !== this.catalogGeneration) return
    if (response.ok) {
      this.catalogProviders = response.value.groups.map(group => group.id)
      this.catalogModels = new Map(
        response.value.groups.map(group => [group.id, group.models.map(model => model.id)]),
      )
      this.catalogStatus = 'ready'
    } else {
      this.catalogStatus = 'error'
    }
    this.publish()
  }

  /**
   * Build the renderer face for this card.
   * @returns the snapshot and staged card actions injected into the renderer.
   */
  inject(): ModelGatewayCardFace {
    return {
      hooks: { modelGatewayCard: this.store },
      toggleEnabled: () => { this.toggleEnabled() },
      setRouteProvider: (index, provider) => { this.setRouteProvider(index, provider) },
      setRouteModel: (index, model) => { this.setRouteModel(index, model) },
      setRouteZone: (index, zone) => { this.setRouteZone(index, zone) },
      setProfileField: (provider, model, patch) => { this.setProfileField(provider, model, patch) },
      addRoute: (seed) => { this.addRoute(seed) },
      removeRoute: (index) => { this.removeRoute(index) },
      addPool: () => this.addPool(),
      setPoolField: (id, patch) => { this.setPoolField(id, patch) },
      removePool: (id) => { this.removePool(id) },
      save: () => { void this.save() },
      discard: () => { this.discard() },
    }
  }

  private currentEnabled(): boolean {
    return this.scope.getSnapshot().value?.enabled ?? true
  }

  private currentRouting(): GatewayRouteEntry[] {
    const value = this.scope.getSnapshot().value
    if (value === undefined) return []
    const routing = value.routing ?? []
    const source = routing.length > 0 ? routing : value.defaultRouting ?? []
    return source.map(route => ({ ...route }))
  }

  private currentProfiles(): GatewayModelProfile[] {
    const value = this.scope.getSnapshot().value
    if (value === undefined) return []
    const profiles = value.profiles ?? []
    const source = profiles.length > 0 ? profiles : value.defaultProfiles ?? []
    return source.map(profile => ({ ...profile, inputModalities: [...profile.inputModalities], natures: [...profile.natures] }))
  }

  private currentPools(): GatewayPool[] {
    const value = this.scope.getSnapshot().value
    if (value === undefined) return []
    const pools = value.pools ?? []
    const source = pools.length > 0 ? pools : value.defaultPools ?? FALLBACK_POOLS
    return source.map(pool => ({ ...pool, models: [...pool.models], prefixes: [...pool.prefixes] }))
  }

  private enabled(): boolean {
    return this.draftEnabled ?? this.currentEnabled()
  }

  private desiredRouting(): GatewayRouteEntry[] {
    return this.draftRouting ?? this.currentRouting()
  }

  private desiredProfiles(): GatewayModelProfile[] {
    return this.draftProfiles ?? this.currentProfiles()
  }

  private desiredPools(): GatewayPool[] {
    return this.draftPools ?? this.currentPools()
  }

  private beginDraft(): void {
    if (this.draftRouting === undefined) {
      const snapshot = this.scope.getSnapshot()
      this.draftEnabled = snapshot.value?.enabled ?? true
      this.draftRouting = this.currentRouting()
      this.draftProfiles = this.currentProfiles()
      this.draftPools = this.currentPools()
      this.draftRevision = snapshot.revision
    }
  }

  private toggleEnabled(): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    this.draftEnabled = !this.draftEnabled
    this.failed = false
    this.publish()
  }

  private setRouteProvider(index: number, provider: string): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    const routing = this.draftRouting!
    if (index < 0 || index >= routing.length) return
    const previous = routing[index]!
    routing[index] = { ...previous, provider }
    this.routingEdited = true
    this.profilesEdited = true
    this.renameProfile(previous.provider, previous.model, provider, previous.model)
    this.failed = false
    this.publish()
  }

  private setRouteModel(index: number, model: string): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    const routing = this.draftRouting!
    if (index < 0 || index >= routing.length) return
    const previous = routing[index]!
    routing[index] = { ...previous, model }
    this.routingEdited = true
    this.profilesEdited = true
    this.renameProfile(previous.provider, previous.model, previous.provider, model)
    this.failed = false
    this.publish()
  }

  private setRouteZone(index: number, zone: GatewayZone): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    const routing = this.draftRouting!
    if (index < 0 || index >= routing.length) return
    routing[index] = { ...routing[index]!, zone }
    this.routingEdited = true
    this.failed = false
    this.publish()
  }

  private setProfileField(
    provider: string,
    model: string,
    patch: Partial<Omit<GatewayModelProfile, 'provider' | 'model'>>,
  ): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    const profiles = this.draftProfiles!
    const index = profiles.findIndex(profile => profile.provider === provider && profile.model === model)
    const base = index === -1 ? defaultProfile(provider, model) : profiles[index]!
    const next: GatewayModelProfile = { ...base, ...patch }
    if (index === -1) profiles.push(next)
    else profiles[index] = next
    this.profilesEdited = true
    this.failed = false
    this.publish()
  }

  /** Rename the profile that follows a route's provider/model change. */
  private renameProfile(oldProvider: string, oldModel: string, provider: string, model: string): void {
    const profiles = this.draftProfiles!
    const index = profiles.findIndex(profile => profile.provider === oldProvider && profile.model === oldModel)
    if (index === -1) return
    profiles[index] = { ...profiles[index]!, provider, model }
  }

  private addRoute(seed?: { zone?: GatewayZone; provider?: string; model?: string }): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    const first = catalogFirstRoute(this.catalogProviders, this.catalogModels)
    const provider = seed?.provider !== undefined ? seed.provider : first.provider
    const model = seed?.model !== undefined ? seed.model : first.model
    const route: GatewayRouteEntry = { zone: seed?.zone ?? 'workspace', provider, model }
    this.draftRouting!.push(route)
    if (this.draftProfiles!.every(profile => profile.provider !== provider || profile.model !== model)) {
      this.draftProfiles!.push(defaultProfile(provider, model))
    }
    this.routingEdited = true
    this.profilesEdited = true
    this.failed = false
    this.publish()
  }

  private removeRoute(index: number): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    const routing = this.draftRouting!
    if (index < 0 || index >= routing.length) return
    const [removed] = routing.splice(index, 1)
    if (removed !== undefined && !routing.some(route => routeKey(route) === routeKey(removed))) {
      this.draftProfiles = this.draftProfiles!
        .filter(profile => profile.provider !== removed.provider || profile.model !== removed.model)
      this.profilesEdited = true
    }
    this.routingEdited = true
    this.failed = false
    this.publish()
  }

  private addPool(): string {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return ''
    this.beginDraft()
    const pool: GatewayPool = {
      id: randomUUID(),
      name: '',
      models: [],
      prefixes: [],
      sticky: false,
    }
    this.draftPools!.push(pool)
    this.poolsEdited = true
    this.failed = false
    this.publish()
    return pool.id
  }

  private setPoolField(id: string, patch: Partial<Omit<GatewayPool, 'id'>>): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    const pools = this.draftPools!
    const index = pools.findIndex(pool => pool.id === id)
    if (index === -1) return
    pools[index] = { ...pools[index]!, ...patch }
    this.poolsEdited = true
    this.failed = false
    this.publish()
  }

  private removePool(id: string): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    const pools = this.draftPools!
    const index = pools.findIndex(pool => pool.id === id)
    if (index === -1) return
    pools.splice(index, 1)
    this.poolsEdited = true
    this.failed = false
    this.publish()
  }

  private clearDraft(): void {
    this.draftEnabled = undefined
    this.draftRouting = undefined
    this.draftProfiles = undefined
    this.draftPools = undefined
    this.draftRevision = undefined
    this.routingEdited = false
    this.profilesEdited = false
    this.poolsEdited = false
    this.failed = false
    this.conflicted = false
  }

  private discard(): void {
    if (this.saving) return
    this.clearDraft()
    this.publish()
  }

  private async save(): Promise<void> {
    const snapshot = this.scope.getSnapshot()
    const desiredEnabled = this.enabled()
    const desiredRouting = this.desiredRouting()
    const desiredProfiles = this.desiredProfiles()
    const desiredPools = this.desiredPools()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving
      || (this.currentEnabled() === desiredEnabled
        && shallowEqualRouting(this.currentRouting(), desiredRouting)
        && shallowEqualProfiles(this.currentProfiles(), desiredProfiles)
        && shallowEqualPools(this.currentPools(), desiredPools))) return
    if (this.draftRouting !== undefined && snapshot.revision !== this.draftRevision) {
      this.conflicted = true
      this.publish()
      return
    }
    const generation = this.saveGeneration
    this.saving = true
    this.failed = false
    this.conflicted = false
    this.publish()
    const ops: SettingsFormPathOp[] = [
      { op: 'set', path: ['enabled'], value: desiredEnabled },
    ]
    if (this.routingEdited) {
      ops.push({ op: 'set', path: ['routing'], value: desiredRouting.map(route => ({ ...route })) })
    }
    if (this.profilesEdited) {
      ops.push({
        op: 'set',
        path: ['profiles'],
        value: desiredProfiles.map(profile => ({
          ...profile,
          inputModalities: [...profile.inputModalities],
          natures: [...profile.natures],
        })),
      })
    }
    if (this.poolsEdited) {
      ops.push({
        op: 'set',
        path: ['pools'],
        value: desiredPools.map(pool => ({ ...pool, models: [...pool.models], prefixes: [...pool.prefixes] })),
      })
    }
    await this.scope.mutate(ops, this.draftRevision)
    if (generation !== this.saveGeneration) return
    const landed = this.currentEnabled() === desiredEnabled
      && shallowEqualRouting(this.currentRouting(), desiredRouting)
      && shallowEqualProfiles(this.currentProfiles(), desiredProfiles)
      && shallowEqualPools(this.currentPools(), desiredPools)
    this.saving = false
    this.failed = !landed
    if (landed) this.clearDraft()
    this.publish()
  }

  private projection(): ModelGatewayCardState {
    const snapshot = this.scope.getSnapshot()
    const desiredRouting = this.desiredRouting()
    const desiredProfiles = this.desiredProfiles()
    const desiredPools = this.desiredPools()
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable,
      dirty: this.currentEnabled() !== this.enabled()
        || !shallowEqualRouting(this.currentRouting(), desiredRouting)
        || !shallowEqualProfiles(this.currentProfiles(), desiredProfiles)
        || !shallowEqualPools(this.currentPools(), desiredPools),
      invalid: false,
      saving: this.saving,
      failed: this.failed,
      enabled: this.enabled(),
      routing: desiredRouting.map(route => ({ ...route })),
      profiles: desiredProfiles.map(profile => ({
        ...profile,
        inputModalities: [...profile.inputModalities],
        natures: [...profile.natures],
      })),
      pools: desiredPools.map(pool => ({ ...pool, models: [...pool.models], prefixes: [...pool.prefixes] })),
      conflicted: this.conflicted,
      catalogProviders: this.catalogProviders,
      catalogModels: this.catalogModels,
      catalogStatus: this.catalogStatus,
    }
  }

  private publish(): void {
    this.store.set(this.projection())
  }
}
