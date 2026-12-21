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

/**
 * One editable model pool: a named group of models with sticky session
 * binding and an optional daily token quota. The routing topology CRUD-edits
 * pools; the gateway runtime binds sessions to sticky pools and skips
 * quota-exhausted pools when choosing routes.
 */
export interface ModelGatewayPool {
  /** Stable pool identity; the runtime binding cache and the editor reference it. */
  readonly id: string
  /** Display name shown on the topology and the pool editor. */
  readonly name: string
  /** Exact model ids belonging to this pool; matched before prefixes. */
  readonly models: string[]
  /** Model id prefixes whose models join this pool when no exact member claims them. */
  readonly prefixes: string[]
  /** Whether a session that used a pool model stays inside the pool afterwards. */
  readonly sticky: boolean
  /** Daily token quota for this pool; absent means unlimited. */
  readonly dailyQuota?: number | undefined
}

export type { ModelProfile }
