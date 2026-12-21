/** Six-dimension model profile and its validation schema. */

import z from '@deepseek-ai/schemastery'

/** Closed set of work natures a model may serve. */
export const MODEL_WORK_NATURES = ['code', 'test', 'research', 'discussion', 'sensitive', 'simple'] as const

/** One work nature; the pool is partitioned by this. */
export type ModelWorkNature = typeof MODEL_WORK_NATURES[number]

/**
 * Narrow an unknown value to a work nature.
 * @param value - Candidate value.
 * @returns Whether the value is a declared work nature.
 */
export function isModelWorkNature(value: unknown): value is ModelWorkNature {
  return typeof value === 'string' && (MODEL_WORK_NATURES as readonly string[]).includes(value)
}

/** Declared relative price tier of one route. */
export const MODEL_COST_TIERS = ['free', 'low', 'standard', 'high'] as const

/** Declared relative price tier of one route. */
export type ModelCostTier = typeof MODEL_COST_TIERS[number]

/** Declared relative speed tier of one route. */
export const MODEL_SPEED_TIERS = ['fast', 'balanced', 'slow'] as const

/** Declared relative speed tier of one route. */
export type ModelSpeedTier = typeof MODEL_SPEED_TIERS[number]

/**
 * Intelligence level: 1 (weakest) to 5 (strongest). A higher level means the
 * model is better in every dimension, so ranking compares level first and only
 * consults the other dimensions between models of equal level.
 */
export type ModelIntelligenceLevel = 1 | 2 | 3 | 4 | 5

/** Request modality a route accepts; structurally identical to `dsh-llm`'s. */
export type ModelRouteModality = 'text' | 'image'

/** Every request modality a route may declare. */
export const MODEL_ROUTE_MODALITIES = ['text', 'image'] as const

/** One exact provider/model route. */
export interface ModelRouteRef {
  /** Registered LLM provider id. */
  readonly provider: string
  /** Provider-owned exact model id. */
  readonly model: string
}

/**
 * The six routing dimensions for one exact route, filled by the user on the
 * model gateway page. Intelligence level is the primary key; the rest break
 * ties inside one level.
 */
export interface ModelProfile extends ModelRouteRef {
  /** Intelligence level 1–5; higher wins first. */
  readonly level: ModelIntelligenceLevel
  /** Declared relative price tier; undeclared sorts last. */
  readonly cost?: ModelCostTier | undefined
  /** Declared relative speed tier; undeclared sorts last. */
  readonly speed?: ModelSpeedTier | undefined
  /** Declared context window; undeclared means "use the live directory value". */
  readonly contextWindow?: number | undefined
  /** Accepted input modalities; default text-only. */
  readonly inputModalities: ModelRouteModality[]
  /** Work natures this route serves. */
  readonly natures: ModelWorkNature[]
}

const WorkNatureSchema = z.union([
  z.const('code' as const), z.const('test' as const), z.const('research' as const),
  z.const('discussion' as const), z.const('sensitive' as const), z.const('simple' as const),
])

const CostTierSchema = z.union([
  z.const('free' as const), z.const('low' as const),
  z.const('standard' as const), z.const('high' as const),
])

const SpeedTierSchema = z.union([
  z.const('fast' as const), z.const('balanced' as const), z.const('slow' as const),
])

const ModalitySchema = z.union([z.const('text' as const), z.const('image' as const)])

/** Schema for {@link ModelProfile}. */
export const ModelProfileSchema: z<ModelProfile> = z.object({
  provider: z.string().min(1).required(),
  model: z.string().min(1).required(),
  level: z.union([
    z.const(1 as const), z.const(2 as const), z.const(3 as const),
    z.const(4 as const), z.const(5 as const),
  ]),
  cost: CostTierSchema as z<ModelCostTier | undefined>,
  speed: SpeedTierSchema as z<ModelSpeedTier | undefined>,
  contextWindow: z.number().step(1).min(1) as z<number | undefined>,
  inputModalities: z.array(ModalitySchema).default(['text' as const]),
  natures: z.array(WorkNatureSchema).default([]),
})
