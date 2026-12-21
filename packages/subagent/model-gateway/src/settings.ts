/** Host-owned model gateway routing configuration exposed to the settings panel. */

import type { Volatile } from '@deepseek-ai/cosmokit'
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { ModelIntelligenceLevel, ModelProfile, ModelRouteModality } from '@deepseek-ai/dsh-model-routing'
import { ModelProfileSchema } from '@deepseek-ai/dsh-model-routing'
import type { Zone } from './types.ts'
import type { ModelGatewayPool } from './types.ts'

/** One editable zone → model routing entry. Order comes from the model profile. */
export interface ModelGatewayRouteEntry {
  /** Session zone this route governs. */
  readonly zone: Zone
  /** Registered LLM provider id. */
  readonly provider: string
  /** Provider-owned exact model id. */
  readonly model: string
}

/** Stored model gateway preference document. */
export interface ModelGatewaySettings {
  /** Whether the gateway routing policy is active. */
  readonly enabled: boolean
  /** User-editable zone → model routing table. */
  readonly routing: readonly ModelGatewayRouteEntry[]
  /** Six-dimension profile per exact route; ranking reads this. */
  readonly profiles: readonly ModelProfile[]
  /** User-editable model pools with sticky binding and daily quotas. */
  readonly pools: readonly ModelGatewayPool[]
}

/** Optional deployment base for the preference. */
export interface ModelGatewayConfigShape {
  /** Initial enabled state inherited when the user document does not override it. */
  readonly enabled: Volatile<boolean>
  /** Initial routing table inherited when the user document does not override it. */
  readonly routing: Volatile<ModelGatewayRouteEntry[]>
  /** Initial profile table inherited when the user document does not override it. */
  readonly profiles: Volatile<ModelProfile[]>
  /** Initial pool table inherited when the user document does not override it. */
  readonly pools: Volatile<ModelGatewayPool[]>
  /** Deployment default routing table used when the user document carries no routing. */
  readonly defaultRouting: Volatile<ModelGatewayRouteEntry[]>
  /** Deployment default profiles used when the user document carries none. */
  readonly defaultProfiles: Volatile<ModelProfile[]>
  /** Deployment default pool table used when the user document carries none. */
  readonly defaultPools: Volatile<ModelGatewayPool[]>
}

const ZoneSchema = z.union([
  z.const('workspace' as const),
  z.const('quick-qa' as const),
])

/** Schema for {@link ModelGatewayRouteEntry}. */
export const ModelGatewayRouteEntrySchema: z<ModelGatewayRouteEntry> = z.object({
  zone: ZoneSchema,
  provider: z.string().min(1).required(),
  model: z.string().min(1).required(),
})

const ModelIdSchema = z.string().min(1)

/** Schema for {@link ModelGatewayPool}. */
export const ModelGatewayPoolSchema: z<ModelGatewayPool> = z.object({
  id: z.string().min(1).required(),
  name: z.string().min(1).required(),
  models: z.array(ModelIdSchema).default([]),
  prefixes: z.array(ModelIdSchema).default([]),
  sticky: z.boolean().default(false),
  dailyQuota: z.number().step(1).min(1) as z<number | undefined>,
})

const LKL_MODEL = 'LKL-GLM-5.2-FP8'
const FLASH_MODEL = 'deepseek-v4-flash'
const PRO_MODEL = 'deepseek-v4-pro'
const K3_MODEL = 'k3'

/**
 * Conservative fallback: the historical route shape with each model's
 * intelligence level, resolved at runtime from the live model directory.
 */
const FALLBACK_SHAPE: readonly { readonly model: string; readonly level: ModelIntelligenceLevel }[] = [
  { model: LKL_MODEL, level: 3 },
  { model: FLASH_MODEL, level: 3 },
  { model: K3_MODEL, level: 3 },
  { model: PRO_MODEL, level: 4 },
]

const FALLBACK_ROUTING: readonly { readonly zone: Zone; readonly model: string }[] = [
  { zone: 'workspace', model: LKL_MODEL },
  { zone: 'workspace', model: FLASH_MODEL },
  { zone: 'workspace', model: K3_MODEL },
  { zone: 'workspace', model: PRO_MODEL },
  { zone: 'quick-qa', model: LKL_MODEL },
  { zone: 'quick-qa', model: FLASH_MODEL },
]

/**
 * Conservative fallback pool table: the internal LKL pool (sticky, 200M
 * tokens/day), the TC-Kimi pool (5M tokens/day), and an other-LKL prefix
 * pool (200M tokens/day). The editor CRUD-edits the user override of this
 * table; the runtime reads the effective table through {@link current}.
 */
const FALLBACK_POOLS: readonly ModelGatewayPool[] = [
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

/** Minimal structural face of the optional LLM directory used by the conservative fallback. */
interface LlmDirectory {
  listProviders(): readonly { readonly id: string }[]
}

/** Host settings owner exposing the model gateway routing preference through configForms. */
export class ModelGatewayConfig extends Service {
  static Config = z.object({
    enabled: z.boolean().default(true).volatile(),
    routing: z.array(ModelGatewayRouteEntrySchema).default([]).volatile(),
    profiles: z.array(ModelProfileSchema).default([]).volatile(),
    pools: z.array(ModelGatewayPoolSchema).default([]).volatile(),
    defaultRouting: z.array(ModelGatewayRouteEntrySchema).default([]).volatile().hidden(true),
    defaultProfiles: z.array(ModelProfileSchema).default([]).volatile().hidden(true),
    defaultPools: z.array(ModelGatewayPoolSchema).default([]).volatile().hidden(true),
  })

  constructor(ctx: Context, private config: ModelGatewayConfigShape) {
    super(ctx, 'modelGatewaySettings')
  }

  /**
   * Read the current effective gateway routing preference.
   * @returns the resolved enabled state, routing table, profiles, and pools.
   */
  current(): ModelGatewaySettings {
    return {
      enabled: this.config.enabled.get(),
      routing: this.effectiveRouting().map(entry => ({ ...entry })),
      profiles: this.effectiveProfiles().map(profile => ({
        ...profile,
        inputModalities: [...profile.inputModalities],
        natures: [...profile.natures],
      })),
      pools: this.effectivePools(),
    }
  }

  /**
   * Resolve the routing table the gateway actually runs: the user override when
   * present, otherwise the deployment `defaultRouting`, otherwise the
   * conservative catalog-derived fallback.
   * @returns the effective zone → model routing table.
   */
  private effectiveRouting(): readonly ModelGatewayRouteEntry[] {
    const configured = this.config.routing.get()
    if (configured.length > 0) return configured
    const defaults = this.config.defaultRouting.get()
    if (defaults.length > 0) return defaults
    return this.fallbackRouting()
  }

  /**
   * Resolve the profile table: the user override when present, otherwise the
   * deployment `defaultProfiles`, otherwise the conservative fallback.
   * @returns the effective six-dimension profile table.
   */
  private effectiveProfiles(): readonly ModelProfile[] {
    const configured = this.config.profiles.get()
    const defaults = this.config.defaultProfiles.get()
    const selected = configured.length > 0 ? configured
      : defaults.length > 0 ? defaults
        : this.fallbackProfiles()
    return selected.map(profile => ({
      ...profile,
      inputModalities: [...profile.inputModalities],
      natures: [...profile.natures],
    }))
  }

  /**
   * Resolve the pool table: the user override when present, otherwise the
   * deployment `defaultPools`, otherwise the conservative fallback pools.
   * The volatile snapshot is deeply frozen, so each pool is copied into the
   * mutable member shape the interface and the schema describe.
   * @returns the effective model pool table.
   */
  private effectivePools(): readonly ModelGatewayPool[] {
    const configured = this.config.pools.get()
    const defaults = this.config.defaultPools.get()
    const selected = configured.length > 0 ? configured
      : defaults.length > 0 ? defaults
        : FALLBACK_POOLS
    return selected.map(pool => ({
      ...pool,
      models: [...pool.models],
      prefixes: [...pool.prefixes],
    }))
  }

  /**
   * Build the conservative fallback: the first live model-directory provider with
   * the historical model ids. Returns empty when no provider is registered, since
   * there is then no directory to resolve a provider from.
   * @returns the fallback routing table, or an empty table with no live provider.
   */
  private fallbackRouting(): readonly ModelGatewayRouteEntry[] {
    const provider = this.firstProvider()
    if (provider === undefined) return []
    return FALLBACK_ROUTING.map(entry => ({ ...entry, provider }))
  }

  /**
   * Build the conservative fallback profiles with the live provider.
   * @returns the fallback profiles, or empty with no live provider.
   */
  private fallbackProfiles(): readonly ModelProfile[] {
    const provider = this.firstProvider()
    if (provider === undefined) return []
    return FALLBACK_SHAPE.map(entry => ({
      provider,
      model: entry.model,
      level: entry.level,
      inputModalities: ['text'] as ModelRouteModality[],
      natures: [],
    }))
  }

  /**
   * Read the first registered provider id.
   * @returns the provider id, or undefined when no provider is registered.
   */
  private firstProvider(): string | undefined {
    const llm: LlmDirectory | undefined = this.ctx.get('llm')
    return llm?.listProviders()[0]?.id
  }
}

export const name = 'model-gateway-settings'
export default ModelGatewayConfig
