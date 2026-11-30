/** Host-owned model gateway routing configuration exposed to the settings panel. */

import type { Volatile } from '@deepseek-ai/cosmokit'
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { ModelIntelligenceLevel, ModelProfile, ModelRouteModality } from '@deepseek-ai/dsh-model-routing'
import { ModelProfileSchema } from '@deepseek-ai/dsh-model-routing'
import type { Zone } from './types.ts'

/** One editable zone → model routing entry. Order comes from the model profile. */
export interface ModelGatewayRouteEntry {
  /** Data-boundary zone this route governs. */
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
  /**
   * Deployment-declared local model ids. The secure zone keeps only routes whose
   * model is listed, so a mis-listed remote route cannot outrank the local model.
   */
  readonly localModels: readonly string[]
}

/** Optional deployment base for the preference. */
export interface ModelGatewayConfigShape {
  /** Initial enabled state inherited when the user document does not override it. */
  readonly enabled: Volatile<boolean>
  /** Initial routing table inherited when the user document does not override it. */
  readonly routing: Volatile<ModelGatewayRouteEntry[]>
  /** Initial profile table inherited when the user document does not override it. */
  readonly profiles: Volatile<ModelProfile[]>
  /** Deployment default routing table used when the user document carries no routing. */
  readonly defaultRouting: Volatile<ModelGatewayRouteEntry[]>
  /** Deployment default profiles used when the user document carries none. */
  readonly defaultProfiles: Volatile<ModelProfile[]>
  /** Deployment-declared local model ids the secure zone may fail over within. */
  readonly localModels: Volatile<string[]>
}

const ZoneSchema = z.union([
  z.const('workspace' as const),
  z.const('quick-qa' as const),
  z.const('secure' as const),
])

/** Schema for {@link ModelGatewayRouteEntry}. */
export const ModelGatewayRouteEntrySchema: z<ModelGatewayRouteEntry> = z.object({
  zone: ZoneSchema,
  provider: z.string().min(1).required(),
  model: z.string().min(1).required(),
})

const LKL_MODEL = 'LKL-GLM-5.2-FP8'
const FLASH_MODEL = 'deepseek-v4-flash'
const PRO_MODEL = 'deepseek-v4-pro'
const K3_MODEL = 'k3'

/**
 * Conservative fallback: the historical route shape with each model's
 * intelligence level, resolved at runtime from the live model directory.
 */
const FALLBACK_SHAPE: readonly { readonly model: string, readonly level: ModelIntelligenceLevel }[] = [
  { model: LKL_MODEL, level: 3 },
  { model: FLASH_MODEL, level: 3 },
  { model: K3_MODEL, level: 3 },
  { model: PRO_MODEL, level: 4 },
]

const FALLBACK_ROUTING: readonly { readonly zone: Zone, readonly model: string }[] = [
  { zone: 'secure', model: LKL_MODEL },
  { zone: 'workspace', model: LKL_MODEL },
  { zone: 'workspace', model: FLASH_MODEL },
  { zone: 'workspace', model: K3_MODEL },
  { zone: 'workspace', model: PRO_MODEL },
  { zone: 'quick-qa', model: LKL_MODEL },
  { zone: 'quick-qa', model: FLASH_MODEL },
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
    defaultRouting: z.array(ModelGatewayRouteEntrySchema).default([]).volatile().hidden(true),
    defaultProfiles: z.array(ModelProfileSchema).default([]).volatile().hidden(true),
    localModels: z.array(z.string().min(1)).default([]).volatile().hidden(true),
  })

  constructor(ctx: Context, private config: ModelGatewayConfigShape) {
    super(ctx, 'modelGatewaySettings')
  }

  /**
   * Read the current effective gateway routing preference.
   * @returns the resolved enabled state, routing table, and profiles.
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
      localModels: [...this.config.localModels.get()],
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
