/** Staged editor for the Host-owned subagent model allowlist. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ModelProviderGroup } from '@deepseek-ai/dsh-api-settings-controller/types'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsFormScope, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** Namespace of the Host-owned subagent model-selection preference. */
export const SUBAGENT_MODEL_SELECTION_NS = 'subagent-model-selection-settings'

/** One exact provider/model route stored as user authorization. */
export interface AllowedSubagentModel {
  provider: string
  model: string
}

/** Work natures a model may serve; mirrors the Host model-pool vocabulary. */
export const MODEL_WORK_NATURES = ['code', 'test', 'research', 'discussion', 'sensitive', 'simple'] as const

/** One work nature. */
export type ModelWorkNature = typeof MODEL_WORK_NATURES[number]

/** Work natures, declared cost/speed, and automatic availability for one exact route. */
export interface ModelCapabilityTag {
  provider: string
  model: string
  /** Intelligence level 1–5; higher wins first. */
  level: 1 | 2 | 3 | 4 | 5
  /** Work natures this model serves; automatic routing filters on this list. */
  natures: ModelWorkNature[]
  /** Accepted input modalities; default text-only. */
  inputModalities: ('text' | 'image')[]
  autoSelectable: boolean
  /** Explicit precedence among same-specialty candidates; higher wins, defaults to 0. */
  priority?: number | undefined
  /** Declared relative price tier; undeclared sorts after every declared tier. */
  cost?: 'free' | 'low' | 'standard' | 'high' | undefined
  /** Declared relative speed tier; undeclared sorts after every declared tier. */
  speed?: 'fast' | 'balanced' | 'slow' | undefined
  /** Declared context window; undeclared means the live directory value. */
  contextWindow?: number | undefined
  /** Concurrency pool a fan-out spreads across; undeclared uses the provider id. */
  pool?: string | undefined
}

/** Aggregated seven-day requests and tokens for one exact route. */
export interface ModelUsageSummary {
  requests: number
  totalTokens: number
}

/** Daily provider/model usage rows read from the Host usage dashboard. */
interface UsageDayLike {
  providers: readonly {
    models: readonly {
      provider: string
      model: string
      requests: number
      totalTokens: number
    }[]
  }[]
}

/** Optional loader for the usage dashboard; undefined when the Remote is not mounted. */
export type ModelUsageLoader = () => Promise<readonly UsageDayLike[]>

/** Inclusive Asia/Shanghai YYYY-MM-DD range ending today, spanning `days` days. */
export function shanghaiRangeDays(days: number): { from: string; to: string } {
  const day = 24 * 60 * 60 * 1000
  const format = (time: number): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(time)
  const to = format(Date.now())
  return { from: format(new Date(`${to}T00:00:00+08:00`).getTime() - (days - 1) * day), to }
}

/** Settings fields stored for subagent model selection. */
export interface SubagentModelSelectionSettings {
  /** Whether model-facing child route selection applies to new Sessions. */
  enabled: boolean
  /** Exact child routes offered to newly composed top-level Sessions. */
  allowedModels: AllowedSubagentModel[]
  /** Whether automatic model assignment by task category is active. */
  autoSelect: boolean
  /** Provider/model entries with work-nature metadata that auto-selection resolves against. */
  modelCapabilities: ModelCapabilityTag[]
}

/** One catalog row joined with a stored route that may no longer be advertised. */
export interface SubagentModelCandidate extends AllowedSubagentModel {
  /** Stable opaque identity used only for lookup. */
  key: string
  /** Adapter-owned provider display name. */
  providerName: string
  /** Adapter-owned model display name. */
  modelName: string
  /** Whether the current adapter catalog advertises this exact route. */
  available: boolean
  /** Whether the current draft authorizes this route. */
  selected: boolean
  /** Configured specialty and automatic availability; absence keeps the route manual-only. */
  capability?: ModelCapabilityTag
}

/** State rendered by the staged allowlist card. */
export interface SubagentModelSelectionCardState extends SettingsFormShell {
  /** Whether the draft enables model-facing child route selection. */
  enabled: boolean
  /** Live catalog joined with stored routes and capability metadata. */
  candidates: readonly SubagentModelCandidate[]
  /** Adapter-directory request state. */
  catalogStatus: 'idle' | 'loading' | 'ready' | 'error'
  /** Whether any provider-local catalog request failed. */
  catalogPartial: boolean
  /** Whether a newer Host revision invalidated the current draft. */
  conflicted: boolean
  /** Whether automatic model assignment by capabilities is active. */
  autoSelect: boolean
  /**
   * Seven-day usage per route, or null while loading or when loading failed.
   * Undefined means the Host usage dashboard is not mounted; the row is hidden.
   */
  usage: ReadonlyMap<string, ModelUsageSummary> | null | undefined
}

/** Registration-side face for the subagent model-selection card. */
export interface SubagentModelSelectionCardFace {
  hooks: {
    /** Card snapshot bound by the renderer as useSubagentModelSelectionCard. */
    subagentModelSelectionCard: SnapshotStore<SubagentModelSelectionCardState>
  }
  /** Stage the enabled state; enabling also loads the adapter directory. */
  toggleEnabled: () => void
  /** Stage one exact route as allowed or denied. */
  toggleModel: (key: string) => void
  /** Stage whether automatic model selection by work nature is active. */
  toggleAutoSelect: () => void
  /** Stage whether one allowed route is available for automatic selection. */
  toggleAutoSelectable: (key: string) => void
  /** Replace the work natures for one allowed route. */
  setCapabilityNatures: (key: string, natures: readonly ModelWorkNature[]) => void
  /** Replace the routing priority for one allowed route. */
  setCapabilityPriority: (key: string, priority: string) => void
  /** Replace the intelligence level (1–5) for one allowed route. */
  setCapabilityLevel: (key: string, level: string) => void
  /** Replace the declared context window; empty undeclares it. */
  setCapabilityContextWindow: (key: string, contextWindow: string) => void
  /** Replace the accepted input modalities. */
  setCapabilityModalities: (key: string, modalities: readonly string[]) => void
  /** Replace the declared price tier; an empty value undeclares it. */
  setCapabilityCost: (key: string, cost: string) => void
  /** Replace the declared speed tier; an empty value undeclares it. */
  setCapabilitySpeed: (key: string, speed: string) => void
  /** Replace the concurrency pool; an empty value undeclares it. */
  setCapabilityPool: (key: string, pool: string) => void
  /** Retry the adapter directory. */
  retryCatalog: () => void
  /** Persist the switch, routes, and capability metadata as one revision-fenced mutation. */
  save: () => void
  /** Drop every staged model-selection field. */
  discard: () => void
}

/**
 * Stable identity for one exact route; callers resolve it by lookup and never parse it.
 * @param route - Provider/model route to identify.
 * @returns Opaque key for lookup within the card.
 */
export function subagentModelKey(route: AllowedSubagentModel): string {
  return `${route.provider}\0${route.model}`
}

/**
 * Join live adapter metadata with stored routes that remain removable after disappearance.
 * @param groups - Current model directory grouped by provider.
 * @param stored - Routes in the effective settings value.
 * @param selected - Opaque route keys selected in the current draft.
 * @param capabilities - Configured specialty and automatic-availability metadata.
 * @returns Candidate rows for the card.
 */
export function subagentModelCandidates(
  groups: readonly ModelProviderGroup[],
  stored: readonly AllowedSubagentModel[],
  selected: ReadonlySet<string>,
  capabilities: readonly ModelCapabilityTag[] = [],
): SubagentModelCandidate[] {
  const storedByKey = new Map(stored.map(route => [subagentModelKey(route), route]))
  const capabilityByKey = new Map(capabilities.map(capability => [subagentModelKey(capability), capability]))
  const candidates = groups.flatMap(group => group.models.map((model): SubagentModelCandidate => {
    const route = { provider: group.id, model: model.id }
    const key = subagentModelKey(route)
    const capability = capabilityByKey.get(key)
    storedByKey.delete(key)
    return {
      ...route,
      key,
      providerName: group.name,
      modelName: model.name,
      available: true,
      selected: selected.has(key),
      ...capability === undefined ? {} : { capability },
    }
  }))
  for (const route of storedByKey.values()) {
    const key = subagentModelKey(route)
    const capability = capabilityByKey.get(key)
    candidates.push({
      ...route,
      key,
      providerName: route.provider,
      modelName: route.model,
      available: false,
      selected: selected.has(key),
      ...capability === undefined ? {} : { capability },
    })
  }
  return candidates
}

function sameRoutes(left: readonly AllowedSubagentModel[], right: readonly AllowedSubagentModel[]): boolean {
  if (left.length !== right.length) return false
  const rightKeys = new Set(right.map(subagentModelKey))
  return left.every(route => rightKeys.has(subagentModelKey(route)))
}

function sameCapabilities(left: readonly ModelCapabilityTag[], right: readonly ModelCapabilityTag[]): boolean {
  if (left.length !== right.length) return false
  const capabilityKey = (cap: ModelCapabilityTag): string =>
    `${cap.provider}\0${cap.model}\0${cap.natures.join(',')}\0${cap.autoSelectable}`
    + `\0${String(cap.priority)}\0${String(cap.cost)}\0${String(cap.speed)}\0${String(cap.pool)}`
  const rightKeys = new Set(right.map(capabilityKey))
  return left.every(cap => rightKeys.has(capabilityKey(cap)))
}

/** Normalize a declared cost tier edit; an empty string undeclares it. */
function parseCapabilityCost(value: string): ModelCapabilityTag['cost'] | undefined {
  return value === 'free' || value === 'low' || value === 'standard' || value === 'high'
    ? value
    : undefined
}

/** Normalize a declared speed tier edit; an empty string undeclares it. */
function parseCapabilitySpeed(value: string): ModelCapabilityTag['speed'] | undefined {
  return value === 'fast' || value === 'balanced' || value === 'slow'
    ? value
    : undefined
}

/** Bridges one configuration form and the live adapter directory onto a staged card. */
export class SubagentModelSelectionCardController {
  private catalogGroups: readonly ModelProviderGroup[] = []
  private catalogPartial = false
  private catalogStatus: SubagentModelSelectionCardState['catalogStatus'] = 'idle'
  private draftEnabled: boolean | undefined
  private draftRoutes: Map<string, AllowedSubagentModel> | undefined
  private draftAutoSelect: boolean | undefined
  private draftModelCapabilities: Map<string, ModelCapabilityTag> | undefined
  private draftRevision: number | undefined
  private saving = false
  private failed = false
  private conflicted = false
  private disposed = false
  private saveGeneration = 0
  private catalogGeneration = 0
  private usage: ReadonlyMap<string, ModelUsageSummary> | null = null
  private usageGeneration = 0
  private usageLoading = false
  private readonly store: SnapshotStore<SubagentModelSelectionCardState>
  private readonly unsubscribe: () => void
  private loadUsage: ModelUsageLoader | undefined

  /**
   * @param scope - bound `subagent-model-selection` configuration form.
   * @param ctx - the card plugin's context, whose `remote.session` namespace
   * answers the Host model catalog.
   */
  constructor(
    private readonly scope: SettingsFormScope<SubagentModelSelectionSettings>,
    private readonly ctx: ClientContext,
  ) {
    this.store = createSnapshotStore(this.projection())
    this.unsubscribe = scope.subscribe(() => {
      if (!this.saving && this.draftRoutes !== undefined
        && this.scope.getSnapshot().revision !== this.draftRevision) {
        if (this.currentEnabled() === this.enabled()
          && sameRoutes(this.currentRoutes(), this.desiredRoutes())
          && this.currentAutoSelect() === this.autoSelectEnabled()
          && sameCapabilities(this.currentCapabilities(), this.desiredCapabilities())) this.clearDraft()
        else this.conflicted = true
      }
      if (this.enabled() && this.catalogStatus === 'idle') void this.loadCatalog()
      this.publish()
    })
    if (this.enabled() && this.catalogStatus === 'idle') void this.loadCatalog()
    // Usage is only meaningful for a pool that can auto-select; loading it
    // scans the Session store, so a disabled pool defers that work.
    if (this.enabled()) void this.refreshUsage()
  }

  /**
   * Attach the usage reader once its Remote namespace mounts, then load.
   * @param loader - reader of the Host usage dashboard.
   */
  attachUsageLoader(loader: ModelUsageLoader): void {
    if (this.disposed) return
    this.loadUsage = loader
    void this.refreshUsage()
  }

  /** Stop observing settings and suppress late directory/write settlements. */
  dispose(): void {
    this.disposed = true
    this.saveGeneration += 1
    this.catalogGeneration += 1
    this.usageGeneration += 1
    this.unsubscribe()
  }

  /**
   * Build the renderer face for this card.
   * @returns The snapshot and staged card actions injected into the renderer.
   */
  inject(): SubagentModelSelectionCardFace {
    return {
      hooks: { subagentModelSelectionCard: this.store },
      toggleEnabled: () => { this.toggleEnabled() },
      toggleModel: (key) => { this.toggleModel(key) },
      retryCatalog: () => { void this.loadCatalog() },
      save: () => { void this.save() },
      discard: () => { this.discard() },
      toggleAutoSelect: () => { this.toggleAutoSelect() },
      toggleAutoSelectable: (key) => { this.toggleAutoSelectable(key) },
      setCapabilityNatures: (key, natures) => { this.setCapabilityNatures(key, natures) },
      setCapabilityPriority: (key, priority) => { this.setCapabilityPriority(key, priority) },
      setCapabilityLevel: (key, level) => { this.setCapabilityLevel(key, level) },
      setCapabilityContextWindow: (key, contextWindow) => { this.setCapabilityContextWindow(key, contextWindow) },
      setCapabilityModalities: (key, modalities) => { this.setCapabilityModalities(key, modalities) },
      setCapabilityCost: (key, cost) => { this.setCapabilityCost(key, cost) },
      setCapabilitySpeed: (key, speed) => { this.setCapabilitySpeed(key, speed) },
      setCapabilityPool: (key, pool) => { this.setCapabilityPool(key, pool) },
    }
  }

  private currentRoutes(): AllowedSubagentModel[] {
    return this.scope.getSnapshot().value?.allowedModels.map(route => ({ ...route })) ?? []
  }

  private currentEnabled(): boolean {
    return this.scope.getSnapshot().value?.enabled ?? false
  }

  private selected(): Set<string> {
    return new Set(this.draftRoutes?.keys() ?? this.currentRoutes().map(subagentModelKey))
  }

  private enabled(): boolean {
    return this.draftEnabled ?? this.currentEnabled()
  }

  private beginDraft(): Map<string, AllowedSubagentModel> {
    if (this.draftRoutes === undefined) {
      const snapshot = this.scope.getSnapshot()
      this.draftEnabled = snapshot.value?.enabled ?? false
      this.draftRoutes = new Map(
        snapshot.value?.allowedModels.map(route => [subagentModelKey(route), { ...route }]) ?? [],
      )
      this.draftAutoSelect = snapshot.value?.autoSelect ?? false
      this.draftModelCapabilities = new Map(
        snapshot.value?.modelCapabilities.map(capability => [
          subagentModelKey(capability),
          { ...capability, natures: [...capability.natures] },
        ]) ?? [],
      )
      this.draftRevision = snapshot.revision
    }
    return this.draftRoutes
  }

  private toggleEnabled(): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    this.draftEnabled = !this.draftEnabled
    this.failed = false
    if (this.draftEnabled && this.catalogStatus === 'idle') void this.loadCatalog()
    if (this.draftEnabled) void this.refreshUsage()
    this.publish()
  }

  private toggleAutoSelect(): void {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || !this.enabled() || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    this.beginDraft()
    this.draftAutoSelect = !this.draftAutoSelect
    this.failed = false
    this.publish()
  }

  private toggleModel(key: string): void {
    if (!this.enabled() || this.saving || !this.scope.getSnapshot().writable) return
    const candidate = this.candidates().find(candidate => candidate.key === key)
    if (candidate === undefined) return
    const routes = this.beginDraft()
    if (routes.has(key)) routes.delete(key)
    else routes.set(key, { provider: candidate.provider, model: candidate.model })
    this.failed = false
    this.publish()
  }

  /** Stage one capability edit; guard checks stay in the calling action. */
  private editCapability(key: string, edit: (capability: ModelCapabilityTag) => ModelCapabilityTag): void {
    if (this.disposed || this.saving || !this.scope.getSnapshot().writable) return
    const candidate = this.candidates().find(candidate => candidate.key === key)
    const routes = this.beginDraft()
    if (candidate === undefined || !routes.has(key)) return
    const current = this.draftModelCapabilities?.get(key)
    this.draftModelCapabilities?.set(key, edit({
      ...current === undefined ? {} : current,
      provider: candidate.provider,
      model: candidate.model,
      natures: [...current?.natures ?? []],
      autoSelectable: current?.autoSelectable ?? true,
      // Legacy drafts predate the six dimensions; level 3 and text-only are the
      // historical baseline.
      level: current?.level ?? 3,
      inputModalities: [...current?.inputModalities ?? ['text']],
    }))
    this.failed = false
    this.publish()
  }

  private toggleAutoSelectable(key: string): void {
    this.editCapability(key, capability => ({ ...capability, autoSelectable: !capability.autoSelectable }))
  }

  private setCapabilityNatures(key: string, natures: readonly ModelWorkNature[]): void {
    this.editCapability(key, capability => ({ ...capability, natures: [...natures] }))
  }

  private setCapabilityPriority(key: string, priority: string): void {
    if (priority.trim() !== '' && !/^-?\d+$/.test(priority.trim())) return
    const parsed = priority.trim() === '' ? undefined : Number(priority.trim())
    if (parsed !== undefined && !Number.isSafeInteger(parsed)) return
    this.editCapability(key, capability => ({ ...capability, priority: parsed }))
  }

  private setCapabilityCost(key: string, cost: string): void {
    this.editCapability(key, capability => ({ ...capability, cost: parseCapabilityCost(cost) }))
  }

  private setCapabilityLevel(key: string, level: string): void {
    if (!/^[1-5]$/.test(level)) return
    this.editCapability(key, capability => ({ ...capability, level: Number(level) as ModelCapabilityTag['level'] }))
  }

  private setCapabilityContextWindow(key: string, contextWindow: string): void {
    const trimmed = contextWindow.trim()
    if (trimmed !== '' && !/^\d+$/.test(trimmed)) return
    const parsed = trimmed === '' ? undefined : Number(trimmed)
    if (parsed !== undefined && (!Number.isSafeInteger(parsed) || parsed <= 0)) return
    this.editCapability(key, capability => ({ ...capability, contextWindow: parsed }))
  }

  private setCapabilityModalities(key: string, modalities: readonly string[]): void {
    this.editCapability(key, capability => ({
      ...capability,
      inputModalities: modalities.filter(modality => modality === 'text' || modality === 'image'),
    }))
  }

  private setCapabilitySpeed(key: string, speed: string): void {
    this.editCapability(key, capability => ({ ...capability, speed: parseCapabilitySpeed(speed) }))
  }

  private setCapabilityPool(key: string, pool: string): void {
    const parsed = pool.trim()
    this.editCapability(key, capability => ({ ...capability, pool: parsed === '' ? undefined : parsed }))
  }

  private clearDraft(): void {
    this.draftEnabled = undefined
    this.draftRoutes = undefined
    this.draftAutoSelect = undefined
    this.draftModelCapabilities = undefined
    this.draftRevision = undefined
    this.failed = false
    this.conflicted = false
  }

  private discard(): void {
    if (this.saving) return
    this.clearDraft()
    this.publish()
  }

  private candidates(): SubagentModelCandidate[] {
    const retained = new Map(this.currentRoutes().map(route => [subagentModelKey(route), route]))
    for (const [key, route] of this.draftRoutes ?? []) retained.set(key, route)
    return subagentModelCandidates(this.catalogGroups, [...retained.values()], this.selected(), this.desiredCapabilities())
  }

  private desiredRoutes(): AllowedSubagentModel[] {
    return [...this.draftRoutes?.values() ?? this.currentRoutes()].map(route => ({ ...route }))
  }

  private currentAutoSelect(): boolean {
    return this.scope.getSnapshot().value?.autoSelect ?? false
  }

  private autoSelectEnabled(): boolean {
    return this.draftAutoSelect ?? this.currentAutoSelect()
  }

  private currentCapabilities(): ModelCapabilityTag[] {
    return this.scope.getSnapshot().value?.modelCapabilities.map(capability => ({
      ...capability,
      natures: [...capability.natures],
    })) ?? []
  }

  private desiredCapabilities(): ModelCapabilityTag[] {
    if (this.draftModelCapabilities === undefined) return this.currentCapabilities()
    return [...this.draftModelCapabilities.values()].map(capability => ({
      ...capability,
      natures: [...capability.natures],
    }))
  }

  private async save(): Promise<void> {
    const snapshot = this.scope.getSnapshot()
    const desiredEnabled = this.enabled()
    const desired = this.desiredRoutes()
    const desiredAuto = this.autoSelectEnabled()
    const desiredCaps = this.desiredCapabilities()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving
      || (this.currentEnabled() === desiredEnabled
        && sameRoutes(this.currentRoutes(), desired)
        && this.currentAutoSelect() === desiredAuto
        && sameCapabilities(this.currentCapabilities(), desiredCaps))
      || (desiredEnabled && desired.length === 0)) return
    if (this.draftRoutes !== undefined && snapshot.revision !== this.draftRevision) {
      this.conflicted = true
      this.publish()
      return
    }
    const generation = this.saveGeneration
    this.saving = true
    this.failed = false
    this.conflicted = false
    this.publish()
    await this.scope.mutate([
      { op: 'set', path: ['enabled'], value: desiredEnabled },
      {
        op: 'set',
        path: ['allowedModels'],
        value: desired.map(route => ({ provider: route.provider, model: route.model })),
      },
      { op: 'set', path: ['autoSelect'], value: desiredAuto },
      {
        op: 'set',
        path: ['modelCapabilities'],
        value: desiredCaps.map(cap => ({
          provider: cap.provider,
          model: cap.model,
          natures: [...cap.natures],
          autoSelectable: cap.autoSelectable,
          ...cap.priority === undefined ? {} : { priority: cap.priority },
          ...cap.cost === undefined ? {} : { cost: cap.cost },
          ...cap.speed === undefined ? {} : { speed: cap.speed },
          ...cap.pool === undefined ? {} : { pool: cap.pool },
        })),
      },
    ], this.draftRevision)
    if (generation !== this.saveGeneration) return
    const landed = this.currentEnabled() === desiredEnabled
      && sameRoutes(this.currentRoutes(), desired)
      && this.currentAutoSelect() === desiredAuto
      && sameCapabilities(this.currentCapabilities(), desiredCaps)
    this.saving = false
    this.failed = !landed
    if (landed) this.clearDraft()
    this.publish()
  }

  /** Invalidate and reload model candidates after a Host model input changes. */
  refreshCatalog(): void {
    if (this.disposed) return
    this.catalogGeneration += 1
    this.catalogStatus = 'idle'
    this.catalogPartial = false
    if (this.enabled()) void this.loadCatalog()
    else this.publish()
  }

  /** Drop Host-specific candidates and drafts, then reload after reconnecting. */
  resetConnection(): void {
    if (this.disposed) return
    this.saveGeneration += 1
    this.saving = false
    this.clearDraft()
    this.catalogGroups = []
    this.refreshCatalog()
  }

  /** Load seven-day usage through the optional dashboard loader. */
  private async refreshUsage(): Promise<void> {
    if (this.loadUsage === undefined || this.usageLoading) return
    const generation = this.usageGeneration
    this.usageLoading = true
    this.usage = null
    this.publish()
    try {
      const days = await this.loadUsage()
      if (this.disposed || generation !== this.usageGeneration) return
      const usage = new Map<string, ModelUsageSummary>()
      for (const day of days) {
        for (const provider of day.providers) {
          for (const model of provider.models) {
            const key = `${model.provider}\0${model.model}`
            const totals = usage.get(key) ?? { requests: 0, totalTokens: 0 }
            totals.requests += model.requests
            totals.totalTokens += model.totalTokens
            usage.set(key, totals)
          }
        }
      }
      this.usage = usage
    } catch {
      if (this.disposed || generation !== this.usageGeneration) return
      this.usage = null
    } finally {
      if (generation === this.usageGeneration) {
        this.usageLoading = false
        this.publish()
      }
    }
  }

  private async loadCatalog(): Promise<void> {
    if (this.disposed || this.catalogStatus === 'loading') return
    const generation = this.catalogGeneration
    this.catalogStatus = 'loading'
    this.catalogPartial = false
    this.publish()
    const response = await this.ctx.remote.models.catalog()
    if (generation !== this.catalogGeneration) return
    if (response.ok) {
      this.catalogGroups = response.value.groups
      this.catalogPartial = response.value.failures.length > 0
      this.catalogStatus = 'ready'
    } else {
      this.catalogStatus = 'error'
    }
    this.publish()
  }

  private projection(): SubagentModelSelectionCardState {
    const snapshot = this.scope.getSnapshot()
    const current = this.currentRoutes()
    const desired = this.desiredRoutes()
    const enabled = this.enabled()
    const desiredAuto = this.autoSelectEnabled()
    const desiredCaps = this.desiredCapabilities()
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable,
      dirty: this.currentEnabled() !== enabled || !sameRoutes(current, desired)
        || this.currentAutoSelect() !== desiredAuto
        || !sameCapabilities(this.currentCapabilities(), desiredCaps),
      invalid: enabled && desired.length === 0,
      saving: this.saving,
      failed: this.failed,
      enabled,
      candidates: this.candidates(),
      catalogStatus: this.catalogStatus,
      catalogPartial: this.catalogPartial,
      conflicted: this.conflicted,
      autoSelect: desiredAuto,
      usage: this.loadUsage === undefined ? undefined : this.usage,
    }
  }

  private publish(): void {
    this.store.set(this.projection())
  }
}
