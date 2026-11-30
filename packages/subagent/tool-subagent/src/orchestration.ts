/** Cross-pool fan-out planning for multi-module subagent dispatch. */
import {
  selectModelsForFanout,
  type AllowedModelRoute,
  type FanoutModelAssignment,
  type ModelCapabilityTag,
  type ModelPoolHeadroom,
  type ModelWorkNature,
} from './model-selection.ts'

/** One unit of work a fan-out may delegate. */
export interface OrchestrationTask {
  /** Short task label supplied to the delegation tool. */
  readonly description: string
  /** Complete delegated task. */
  readonly prompt: string
}

/** How many children the plan starts. */
export type OrchestrationKind = 'single' | 'fan-out'

/** The decision and assignment set for one fan-out request. */
export interface OrchestrationPlan {
  /** `single` for one child, `fan-out` for several. */
  readonly kind: OrchestrationKind
  /** One assignment per planned child, in request order. */
  readonly assignments: readonly FanoutModelAssignment[]
  /** True when at least one assignment exceeded its pool's headroom. */
  readonly oversubscribed: boolean
}

/**
 * Plan a fan-out: assign each work nature a route spread across pools. The
 * planned child count is `min(tasks, maxAgents)`, so a single-module task
 * stays single-agent while independent modules fan out up to the cap.
 * @param tasks - Work units to delegate, in priority order.
 * @param natures - Work nature per task, aligned with `tasks`.
 * @param routes - Session-authorized routes.
 * @param capabilities - Configured specialty, availability, and pool metadata.
 * @param headroom - Available concurrent slots per pool at this instant.
 * @param maxAgents - Deployment ceiling on planned children.
 * @returns The kind, assignments, and oversubscription flag.
 * @throws When a planned task's nature has no authorized candidate.
 */
export function planFanout(
  tasks: readonly OrchestrationTask[],
  natures: readonly ModelWorkNature[],
  routes: readonly AllowedModelRoute[],
  capabilities: readonly ModelCapabilityTag[],
  headroom: ModelPoolHeadroom,
  maxAgents: number,
): OrchestrationPlan {
  if (!Number.isSafeInteger(maxAgents) || maxAgents < 1) {
    throw new Error('orchestration maxAgents must be a positive safe integer')
  }
  const planned = Math.min(tasks.length, maxAgents)
  if (planned <= 0) return { kind: 'single', assignments: [], oversubscribed: false }
  const assignments = selectModelsForFanout(
    natures.slice(0, planned).map(nature => ({ nature })),
    routes,
    capabilities,
    headroom,
  )
  return {
    kind: planned === 1 ? 'single' : 'fan-out',
    assignments,
    oversubscribed: assignments.some(assignment => assignment.oversubscribed),
  }
}

/** Task kind that selects the split policy. */
export type OrchestrationTaskKind = 'code' | 'test' | 'research' | 'discussion'

/** Signals the split decision reads. */
export interface OrchestrationSignals {
  /** Task kind. */
  readonly kind: OrchestrationTaskKind
  /** Independent work units: modules, test groups, or research questions. */
  readonly units: number
  /** Whether the units share write scope or must be sequenced. */
  readonly coupled: boolean
  /** Whether a mechanical verifier (tests/build/lint) can arbitrate. */
  readonly verifiable: boolean
  /** Deployment ceiling on children. */
  readonly maxAgents: number
  /** Available concurrent slots per pool. */
  readonly headroom: ModelPoolHeadroom
}

/** The split decision before route assignment. */
export type OrchestrationDecision =
  | { readonly kind: 'single' }
  | { readonly kind: 'discussion' }
  | { readonly kind: 'fan-out'; readonly agents: number }

/**
 * Decide whether to split, and how many children, from task kind and structure.
 * Policy: a single code module stays single-agent; coupled or unverifiable code
 * stays single-agent; tests and research fan out; method discussion goes to the
 * discussion room; the child count is bounded by the units, the deployment cap,
 * and the live pool capacity.
 * @param signals - Task kind and structural signals.
 * @returns The decision; `fan-out` carries the planned child count.
 * @throws When `units` or `maxAgents` is not a positive safe integer.
 */
export function decideOrchestration(signals: OrchestrationSignals): OrchestrationDecision {
  if (!Number.isSafeInteger(signals.units) || signals.units < 1) {
    throw new Error('orchestration units must be a positive safe integer')
  }
  if (!Number.isSafeInteger(signals.maxAgents) || signals.maxAgents < 1) {
    throw new Error('orchestration maxAgents must be a positive safe integer')
  }
  if (signals.kind === 'discussion') return { kind: 'discussion' }
  if (signals.kind === 'code') {
    if (signals.units === 1) return { kind: 'single' }
    if (signals.coupled) return { kind: 'single' }
    if (!signals.verifiable) return { kind: 'single' }
  }
  let capacity = 0
  for (const slots of signals.headroom.values()) capacity += slots
  // An empty headroom map means no deployment-declared pools: no enforcement.
  // Declared pools with zero slots are a real full state and degrade to single.
  const ceiling = signals.headroom.size === 0 ? signals.maxAgents : Math.min(signals.maxAgents, capacity)
  const agents = Math.min(signals.units, ceiling)
  return agents <= 1 ? { kind: 'single' } : { kind: 'fan-out', agents }
}
