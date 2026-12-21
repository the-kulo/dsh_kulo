/** Model-call gateway settings: zone routes, six-dimension profiles, and model pools. */

export {
  ModelGatewayConfig,
  ModelGatewayRouteEntrySchema,
  ModelGatewayPoolSchema,
} from './settings.ts'
export type {
  ModelGatewayRouteEntry,
  ModelGatewaySettings,
  ModelGatewayConfigShape,
} from './settings.ts'
export { AllowedModelRouteSchema } from './types.ts'
export type { AllowedModelRoute, ModelGatewayPool, ModelTier, Zone, ModelProfile } from './types.ts'
export { poolById, poolContains, resolveModelPool } from './pools.ts'
