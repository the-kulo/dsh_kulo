/** Gateway type definitions and schemastery schemas for configuration-boundary validation. */

import z from '@deepseek-ai/schemastery'
import type { ModelProfile } from '@deepseek-ai/dsh-model-routing'

/** Session zone whose model routing table the gateway follows. */
export type Zone = 'workspace' | 'quick-qa'

/**
 * @deprecated Intelligence level replaced the failover tier. Retained so older
 * imports keep compiling; new code reads `ModelProfile.level`.
 */
export type ModelTier = 'expert' | 'pool' | 'local'

/** One authorized provider/model route. */
export interface AllowedModelRoute {
  /** Registered LLM provider id. */
  readonly provider: string
  /** Provider-owned exact model id. */
  readonly model: string
}

/** Schema for {@link AllowedModelRoute}. */
export const AllowedModelRouteSchema: z<AllowedModelRoute> = z.object({
  provider: z.string().min(1).required(),
  model: z.string().min(1).required(),
})

export type { ModelProfile }
