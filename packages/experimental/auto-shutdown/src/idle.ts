/**
 * Pure quiescence rules for the auto-shutdown watcher. The plugin owns event
 * subscription, scheduling, and subprocess execution; these predicates are the
 * testable decision.
 * @module @deepseek-ai/dsh-experimental-auto-shutdown/idle
 */

import type { JobStatus } from '@deepseek-ai/dsh-jobs'

/** The agent facts one quiescence check reads. */
export interface IdleAgentSnapshot {
  readonly status: 'idle' | 'running'
  readonly seq: number
}

/**
 * Whether every agent is idle and no background job occupies the host.
 * @param agents - live agent snapshots.
 * @param activeJobCount - jobs currently running or stopping.
 * @returns true only for a fully idle host.
 */
export function isQuiescent(agents: readonly IdleAgentSnapshot[], activeJobCount: number): boolean {
  return activeJobCount === 0 && agents.every(agent => agent.status === 'idle')
}

/**
 * Whether one job status still occupies the host.
 * @param status - job lifecycle status.
 * @returns true while the job runs or is stopping.
 */
export function isActiveJobStatus(status: JobStatus): boolean {
  return status === 'running' || status === 'stopping'
}

/**
 * Whether the stable idle window elapsed.
 * @param now - current epoch milliseconds.
 * @param lastActivityAt - epoch milliseconds of the last observed activity.
 * @param idleMs - required stable idle window.
 * @returns true once the window elapsed.
 */
export function idleWindowElapsed(now: number, lastActivityAt: number, idleMs: number): boolean {
  return now - lastActivityAt >= idleMs
}
