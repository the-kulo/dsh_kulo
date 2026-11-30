/** Host-owned concurrency pools that bound cross-provider model fan-out. */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { ModelPoolHeadroom } from './model-selection.ts'
import { ModelPoolTracker, modelPoolHeadroom, type ModelPoolLimit, type ModelPoolStatus } from './model-pool.ts'

/** Schema for one declared pool ceiling. */
export const ModelPoolLimitSchema: z<ModelPoolLimit> = z.object({
  id: z.string().min(1),
  maxConcurrent: z.number().step(1).min(1),
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Live concurrency pools for model fan-out. */
    subagentModelPools: SubagentModelPoolService
  }
}

/** Deployment-declared pool ceilings. */
export interface Config {
  /** Declared pool ceilings; an undeclared pool has no headroom. */
  limits: ModelPoolLimit[]
}

/**
 * Owns per-pool concurrency ceilings and the live in-flight count. A fan-out
 * selector reads {@link SubagentModelPoolService.headroom} so children spread
 * across pools instead of saturating one provider's rate limit.
 */
export class SubagentModelPoolService extends Service {
  static Config = z.object({
    /** Declared pool ceilings; an undeclared pool has no headroom. */
    limits: z.array(ModelPoolLimitSchema).default([]),
  })

  private readonly tracker: ModelPoolTracker

  /**
   * @param ctx - the service's own context.
   * @param config - resolved pool ceilings.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'subagentModelPools')
    this.tracker = new ModelPoolTracker(config.limits)
  }

  /**
   * Read the live per-pool headroom a fan-out selector consumes.
   * @returns Available slots keyed by pool id.
   */
  headroom(): ModelPoolHeadroom {
    return modelPoolHeadroom(this.tracker.snapshot())
  }

  /**
   * Read every declared pool's live status.
   * @returns One status per declared pool.
   */
  status(): ReadonlyMap<string, ModelPoolStatus> {
    return this.tracker.snapshot()
  }

  /**
   * Reserve one slot in a pool.
   * @param pool - Pool id to reserve.
   * @returns Whether the reservation landed.
   */
  acquire(pool: string): boolean {
    return this.tracker.acquire(pool)
  }

  /**
   * Release one reservation.
   * @param pool - Pool id to release.
   */
  release(pool: string): void {
    this.tracker.release(pool)
  }
}

export const name = 'subagent-model-pools'
export default SubagentModelPoolService
