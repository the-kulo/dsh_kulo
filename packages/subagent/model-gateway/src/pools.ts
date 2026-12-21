/** Pure pool-membership resolution shared by the settings editor and the gateway runtime. */

import type { ModelGatewayPool } from './types.ts'

/**
 * Resolve the pool one model id belongs to. Pools are scanned in table order;
 * within one pool an exact member wins over a prefix, and the first pool that
 * claims the model wins overall, so an earlier exact pool shadows a later
 * prefix pool (the internal-LKL-before-other-LKL ordering).
 * @param pools - the effective pool table.
 * @param model - provider-owned exact model id to resolve.
 * @returns the first claiming pool, or undefined when no pool claims the model.
 */
export function resolveModelPool(pools: readonly ModelGatewayPool[], model: string): ModelGatewayPool | undefined {
  for (const pool of pools) {
    if (poolContains(pool, model)) return pool
  }
  return undefined
}

/**
 * Whether one pool claims one model id: exact membership first, then prefixes.
 * @param pool - pool whose membership is tested.
 * @param model - provider-owned exact model id to test.
 * @returns whether the pool claims the model.
 */
export function poolContains(pool: ModelGatewayPool, model: string): boolean {
  return pool.models.includes(model) || pool.prefixes.some(prefix => model.startsWith(prefix))
}

/**
 * Find one pool by its stable id.
 * @param pools - the effective pool table.
 * @param id - pool id to look up.
 * @returns the pool with that id, or undefined when absent.
 */
export function poolById(pools: readonly ModelGatewayPool[], id: string): ModelGatewayPool | undefined {
  return pools.find(pool => pool.id === id)
}
