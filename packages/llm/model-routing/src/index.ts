/** Shared model routing vocabulary: six-dimension profiles and their ranking. */

export { ModelProfileSchema } from './types.ts'
export {
  MODEL_COST_TIERS,
  MODEL_ROUTE_MODALITIES,
  MODEL_SPEED_TIERS,
  MODEL_WORK_NATURES,
  isModelWorkNature,
} from './types.ts'
export type {
  ModelCostTier,
  ModelIntelligenceLevel,
  ModelProfile,
  ModelRouteModality,
  ModelRouteRef,
  ModelSpeedTier,
  ModelWorkNature,
} from './types.ts'
export { compareModelProfiles, rankModelProfiles } from './rank.ts'
