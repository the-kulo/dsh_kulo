/** Concurrency-pool accounting for cross-provider model fan-out. */
import type { ModelPoolHeadroom } from './model-selection.ts'

/** One pool's declared concurrency ceiling. */
export interface ModelPoolLimit {
  /** Stable pool id; matches `ModelCapabilityTag.pool`. */
  readonly id: string
  /** Maximum concurrent child activations this pool may carry. */
  readonly maxConcurrent: number
}

/** One pool's live concurrency status. */
export interface ModelPoolStatus {
  readonly id: string
  readonly maxConcurrent: number
  readonly active: number
  readonly headroom: number
}

/**
 * Reject a malformed pool-limit list at a configuration boundary.
 * @param limits - Candidate pool limits to validate.
 * @returns an assertion that the candidate is a validated limit array.
 */
export function assertModelPoolLimits(limits: unknown): asserts limits is readonly ModelPoolLimit[] {
  if (!Array.isArray(limits)) {
    throw new Error('subagent model pool limits requires an array')
  }
  const seen = new Set<string>()
  for (const candidate of limits) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)
      || typeof candidate.id !== 'string' || candidate.id.length === 0
      || !Number.isSafeInteger(candidate.maxConcurrent) || candidate.maxConcurrent < 1) {
      throw new Error('subagent model pool limits require a non-empty id and a positive integer maxConcurrent')
    }
    if (seen.has(candidate.id)) {
      throw new Error(`subagent model pool limits repeat pool "${candidate.id}"`)
    }
    seen.add(candidate.id)
  }
}

/**
 * Instance-owned concurrency accounting. One instance belongs to one service
 * or tool scope; the class holds no module-level state.
 */
export class ModelPoolTracker {
  private readonly limits = new Map<string, number>()
  private readonly active = new Map<string, number>()

  /**
   * @param limits - Declared per-pool concurrency ceilings.
   */
  constructor(limits: readonly ModelPoolLimit[]) {
    assertModelPoolLimits(limits)
    for (const limit of limits) this.limits.set(limit.id, limit.maxConcurrent)
  }

  /**
   * Read one pool's remaining slots. An undeclared pool has no headroom.
   * @param pool - Pool id to read.
   * @returns Available concurrent slots, never negative.
   */
  headroomOf(pool: string): number {
    return Math.max(0, (this.limits.get(pool) ?? 0) - (this.active.get(pool) ?? 0))
  }

  /**
   * Read one pool's live status.
   * @param pool - Pool id to read.
   * @returns The status, or undefined for an undeclared pool.
   */
  statusOf(pool: string): ModelPoolStatus | undefined {
    const maxConcurrent = this.limits.get(pool)
    if (maxConcurrent === undefined) return undefined
    const activeCount = this.active.get(pool) ?? 0
    return {
      id: pool,
      maxConcurrent,
      active: activeCount,
      headroom: Math.max(0, maxConcurrent - activeCount),
    }
  }

  /**
   * Reserve one slot in a pool.
   * @param pool - Pool id to reserve.
   * @returns Whether the reservation landed; false when the pool is undeclared or full.
   */
  acquire(pool: string): boolean {
    if (this.headroomOf(pool) <= 0) return false
    this.active.set(pool, (this.active.get(pool) ?? 0) + 1)
    return true
  }

  /**
   * Release one reservation. An undeclared or idle pool is ignored.
   * @param pool - Pool id to release.
   */
  release(pool: string): void {
    const current = this.active.get(pool)
    if (current === undefined) return
    this.active.set(pool, Math.max(0, current - 1))
  }

  /**
   * Detached snapshot for observers and logs.
   * @returns One status per declared pool.
   */
  snapshot(): ReadonlyMap<string, ModelPoolStatus> {
    const snapshot = new Map<string, ModelPoolStatus>()
    for (const pool of this.limits.keys()) {
      const status = this.statusOf(pool)
      if (status !== undefined) snapshot.set(pool, status)
    }
    return snapshot
  }
}

/**
 * Project a status snapshot into the headroom map a fan-out selector consumes.
 * @param snapshot - Live per-pool status.
 * @returns Available slots keyed by pool id.
 */
export function modelPoolHeadroom(snapshot: ReadonlyMap<string, ModelPoolStatus>): ModelPoolHeadroom {
  const headroom = new Map<string, number>()
  for (const [pool, status] of snapshot) headroom.set(pool, status.headroom)
  return headroom
}
