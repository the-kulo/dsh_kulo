/**
 * One chain's live runtime: child activation, settlement, automatic advancement,
 * retry, and the signal that wakes the manager.
 *
 * The runtime never polls. It awaits each child activation's result promise and
 * advances from that settlement; a blocked or completed chain wakes the manager
 * once with a bounded notice.
 *
 * @module @deepseek-ai/dsh-session-chain/runtime
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import type { SubagentActivation, SubagentResult } from '@deepseek-ai/dsh-subagent'
import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { errorMessage } from '@deepseek-ai/dsh-error'
import { SessionChainError } from './error.ts'
import type { ChainJournal } from './journal.ts'
import type { ResolvedChainConfig } from './config.ts'
import type {
  ChainDecisionRequest,
  ChainId,
  ChainState,
  ChainTaskFailure,
  ChainTaskId,
  ChainTaskState,
} from './types.ts'
import type { ChainProjectionState } from './state.ts'
import { chainSettled, readyTasks } from './state.ts'

/** One chain signal payload. */
interface SignalPayload {
  readonly reason: string
  readonly taskId?: ChainTaskId
  readonly detail?: string
}

/** Bound one text to a character ceiling with an ellipsis. */
function truncate(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, Math.max(0, limit - 1))}…`
}

/** Join the text blocks of one child result. */
function resultText(result: SubagentResult): string {
  return result.output
    .filter((block): block is Extract<ContentBlock, { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('\n')
    .trim()
}

/** Map a recovered `turn/end` reason to a child stop reason. */
function recoveredStopReason(kind: string | undefined): SubagentResult['stopReason'] {
  switch (kind) {
    case 'completed': return 'completed'
    case 'max-tokens': return 'max-tokens'
    case 'aborted':
    case 'interrupted':
      return 'aborted'
    default:
      return 'error'
  }
}

/**
 * Live runtime for one chain, owned by the manager Session's service lifetime.
 */
export class ChainRuntime {
  private readonly controller = new AbortController()
  private readonly activations = new Map<ChainTaskId, SubagentActivation>()
  private readonly pending = new Set<Promise<void>>()
  private disposed = false
  private aborted = false

  /**
   * @param ctx - chain service context.
   * @param journal - serialized append-and-flush journal.
   * @param projection - chain projection handle owned by the service.
   * @param manager - exact live manager Agent.
   * @param chainId - chain this runtime drives.
   * @param config - resolved deployment values.
   */
  constructor(
    private readonly ctx: Context,
    private readonly journal: ChainJournal,
    private readonly projection: ProjectionHandle<ChainProjectionState>,
    private readonly manager: Agent,
    private readonly chainId: ChainId,
    private readonly config: ResolvedChainConfig,
  ) {}

  /** Manager Session identity this runtime belongs to. */
  get managerSessionId(): SessionId {
    return this.manager.session.id
  }

  /** Read the current chain value from the projection. */
  private state(): ChainState {
    const projection = this.projection.stateOf(this.manager.session)
    if (projection.failure !== undefined) {
      throw new SessionChainError(projection.failure, 'CHAIN_STATE_CORRUPT')
    }
    const chain = projection.chains.find(candidate => candidate.chainId === this.chainId)
    if (chain === undefined) {
      throw new SessionChainError(`chain "${this.chainId}" is not in the projection`, 'CHAIN_STATE_CORRUPT')
    }
    return chain
  }

  /** Start every ready task; safe to call repeatedly. */
  async start(): Promise<void> {
    await this.journal.transact(this.manager.session.id, async () => {
      await this.startReady()
    })
  }

  /** Start every ready task while the chain is active. */
  private async startReady(): Promise<void> {
    if (this.disposed || this.aborted) return
    const chain = this.state()
    if (chain.status !== 'active') return
    for (const task of readyTasks(chain)) {
      if (this.activations.has(task.id)) continue
      await this.startTask(task)
    }
  }

  /** Start one attempt of one task. */
  private async startTask(task: ChainTaskState): Promise<void> {
    const attempt = task.attempt + 1
    const prompt = this.renderPrompt(this.state(), task, attempt)
    const activation = await this.ctx.subagents.startActivation({
      provider: this.config.provider,
      label: `${this.state().title}/${task.id}`,
      prompt: [{ type: 'text', text: prompt }],
      parent: this.manager,
      delivery: 'caller',
      signal: this.controller.signal,
    })
    if (this.disposed || this.aborted) {
      await this.disposeActivation(activation)
      return
    }
    this.activations.set(task.id, activation)
    await this.journal.appendAndFlush(this.manager, [[
      'chain/task/started',
      {
        version: 1,
        chainId: this.chainId,
        taskId: task.id,
        attempt,
        childSessionId: activation.childId,
        startedAt: Date.now(),
      },
    ]])
    const tracked = this.awaitSettlement(task.id, attempt, activation)
      .catch((error: unknown) => {
        this.ctx.logger.warn(`session-chain: settlement of task "${task.id}" failed: ${errorMessage(error)}`)
      })
    this.pending.add(tracked)
    void tracked.finally(() => {
      this.pending.delete(tracked)
    })
  }

  /** Await one activation, then settle it. */
  private async awaitSettlement(
    taskId: ChainTaskId,
    attempt: number,
    activation: SubagentActivation,
  ): Promise<void> {
    let result: SubagentResult
    try {
      result = await activation.result
    } catch (error: unknown) {
      result = {
        output: [],
        stopReason: 'error',
        diagnostic: `child result failed: ${errorMessage(error)}`,
      }
    }
    await this.disposeActivation(activation)
    if (this.activations.get(taskId) === activation) this.activations.delete(taskId)
    if (this.disposed || this.aborted) return
    await this.journal.transact(this.manager.session.id, async () => {
      await this.settle(taskId, attempt, result)
    })
  }

  /** Release one activation, containing teardown failures. */
  private async disposeActivation(activation: SubagentActivation): Promise<void> {
    try {
      await activation.dispose()
    } catch (error: unknown) {
      this.ctx.logger.warn(`session-chain: child ${activation.childId} disposal failed: ${errorMessage(error)}`)
    }
  }

  /** Apply one settled attempt. */
  private async settle(taskId: ChainTaskId, attempt: number, result: SubagentResult): Promise<void> {
    const chain = this.state()
    const task = chain.tasks.find(candidate => candidate.id === taskId)
    if (task === undefined || task.status !== 'running' || task.attempt !== attempt) return
    const success = result.stopReason === 'completed'
    if (success) {
      const text = resultText(result)
      const summary = truncate(
        text.length > 0 ? text : `completed with stop reason ${result.stopReason}`,
        this.config.summaryChars,
      )
      await this.journal.appendAndFlush(this.manager, [[
        'chain/task/settled',
        {
          version: 1,
          chainId: this.chainId,
          taskId,
          attempt,
          outcome: 'succeeded',
          result: { summary },
          settledAt: Date.now(),
        },
      ]])
      const after = this.state()
      if (after.status === 'completed') {
        await this.complete(after)
        return
      }
      if (task.advance === 'ask') {
        this.signal(after, { reason: 'task-finished', taskId, detail: summary })
        return
      }
      await this.startReady()
      return
    }
    const failure: ChainTaskFailure = {
      stopReason: result.stopReason,
      ...result.diagnostic === undefined ? {} : { diagnostic: truncate(result.diagnostic, this.config.summaryChars) },
    }
    const canRetry = attempt <= task.maxRetries
    await this.journal.appendAndFlush(this.manager, [[
      'chain/task/settled',
      {
        version: 1,
        chainId: this.chainId,
        taskId,
        attempt,
        outcome: canRetry ? 'retrying' : 'failed',
        failure,
        settledAt: Date.now(),
      },
    ]])
    if (canRetry) {
      const next = this.state().tasks.find(candidate => candidate.id === taskId)
      if (next !== undefined) await this.startTask(next)
      return
    }
    await this.journal.appendAndFlush(this.manager, [[
      'chain/blocked',
      {
        version: 1,
        chainId: this.chainId,
        taskId,
        reason: 'retries-exhausted',
        ...failure.diagnostic === undefined ? {} : { diagnostic: failure.diagnostic },
        blockedAt: Date.now(),
      },
    ]])
    this.signal(this.state(), {
      reason: 'retries-exhausted',
      taskId,
      detail: failure.diagnostic ?? failure.stopReason,
    })
  }

  /** Record chain completion and wake the manager once. */
  private async complete(chain: ChainState): Promise<void> {
    const summary = `Chain "${chain.title}" completed ${chain.tasks.length} task(s).`
    await this.journal.appendAndFlush(this.manager, [[
      'chain/completed',
      { version: 1, chainId: this.chainId, summary, completedAt: Date.now() },
    ]])
    this.signal(this.state(), { reason: 'chain-completed', detail: summary })
  }

  /** Append a chain-completed event when every task is terminal and none failed. */
  private async maybeComplete(): Promise<void> {
    const chain = this.state()
    if (chain.status === 'active' && chainSettled(chain)) await this.complete(chain)
  }

  /**
   * Apply one manager decision.
   * @param request - decision, optional task, and note.
   * @returns the chain state after the decision.
   */
  async decide(request: ChainDecisionRequest): Promise<ChainState> {
    const chain = this.state()
    if (chain.status === 'aborted') {
      throw new SessionChainError('the chain is already aborted', 'CHAIN_INVALID_REQUEST')
    }
    const taskId = request.taskId === undefined ? undefined : this.requireTaskId(request.taskId)
    switch (request.decision) {
      case 'advance': {
        await this.journal.appendAndFlush(this.manager, [[
          'chain/decision',
          {
            version: 1,
            chainId: this.chainId,
            ...taskId === undefined ? {} : { taskId },
            decision: 'advance',
            ...request.note === undefined ? {} : { note: request.note },
            decidedAt: Date.now(),
          },
        ]])
        await this.startReady()
        await this.maybeComplete()
        return this.state()
      }
      case 'retry': {
        if (taskId === undefined) throw new SessionChainError('retry needs a taskId', 'CHAIN_INVALID_REQUEST')
        const task = this.requireTask(chain, taskId)
        if (task.status !== 'failed') {
          throw new SessionChainError(`task "${taskId}" is ${task.status}, not failed`, 'CHAIN_INVALID_REQUEST')
        }
        await this.journal.appendAndFlush(this.manager, [
          ['chain/decision', {
            version: 1,
            chainId: this.chainId,
            taskId,
            decision: 'retry',
            ...request.note === undefined ? {} : { note: request.note },
            decidedAt: Date.now(),
          }],
          ['chain/task/retried', { version: 1, chainId: this.chainId, taskId, retriedAt: Date.now() }],
        ])
        await this.startReady()
        await this.maybeComplete()
        return this.state()
      }
      case 'skip': {
        if (taskId === undefined) throw new SessionChainError('skip needs a taskId', 'CHAIN_INVALID_REQUEST')
        const task = this.requireTask(chain, taskId)
        if (task.status === 'succeeded') {
          throw new SessionChainError(`task "${taskId}" already succeeded`, 'CHAIN_INVALID_REQUEST')
        }
        await this.journal.appendAndFlush(this.manager, [
          ['chain/decision', {
            version: 1,
            chainId: this.chainId,
            taskId,
            decision: 'skip',
            ...request.note === undefined ? {} : { note: request.note },
            decidedAt: Date.now(),
          }],
          ['chain/task/skipped', {
            version: 1,
            chainId: this.chainId,
            taskId,
            reason: request.note ?? 'skipped by the manager',
            skippedAt: Date.now(),
          }],
        ])
        await this.startReady()
        await this.maybeComplete()
        return this.state()
      }
      case 'stop': {
        await this.journal.appendAndFlush(this.manager, [
          ['chain/decision', {
            version: 1,
            chainId: this.chainId,
            ...taskId === undefined ? {} : { taskId },
            decision: 'stop',
            ...request.note === undefined ? {} : { note: request.note },
            decidedAt: Date.now(),
          }],
          ['chain/aborted', {
            version: 1,
            chainId: this.chainId,
            reason: request.note ?? 'stopped by the manager',
            abortedAt: Date.now(),
          }],
        ])
        this.stopChildren()
        return this.state()
      }
    }
  }

  /**
   * Abort the chain and stop its children.
   * @param reason - human reason recorded in the abort event.
   * @returns the aborted chain state.
   */
  async abort(reason: string): Promise<ChainState> {
    const chain = this.state()
    if (chain.status !== 'aborted') {
      await this.journal.appendAndFlush(this.manager, [[
        'chain/aborted',
        { version: 1, chainId: this.chainId, reason, abortedAt: Date.now() },
      ]])
    }
    this.stopChildren()
    return this.state()
  }

  /** Stop children without appending an event; used on manager disposal. */
  async dispose(): Promise<void> {
    this.disposed = true
    this.stopChildren()
    await Promise.allSettled([...this.pending])
  }

  /** Stop every live child and release its activation. */
  private stopChildren(): void {
    this.aborted = true
    this.controller.abort(new SessionChainError('the chain stopped', 'CHAIN_DISPOSED'))
    for (const activation of this.activations.values()) {
      void this.disposeActivation(activation)
    }
    this.activations.clear()
  }

  /**
   * Recover one chain after a restart: settle running attempts from the child
   * logs, then resume ready work.
   * @param options - `notifyBlocked: false` suppresses the recovery notice when
   *   the caller is about to apply a manager decision.
   */
  async recover(options: { readonly notifyBlocked?: boolean } = {}): Promise<void> {
    const chain = this.state()
    if (chain.status === 'aborted' || chain.status === 'completed') return
    for (const task of chain.tasks) {
      if (task.status === 'running') {
        const result = await this.inspectChild(task)
        await this.journal.transact(this.manager.session.id, async () => {
          await this.settle(task.id, task.attempt, result)
        })
      } else if (task.status === 'retrying') {
        await this.journal.transact(this.manager.session.id, async () => {
          await this.startTask(task)
        })
      }
    }
    const after = this.state()
    if (after.status === 'active') {
      await this.journal.transact(this.manager.session.id, async () => {
        await this.startReady()
      })
    } else if (after.status === 'blocked' && options.notifyBlocked !== false) {
      this.signal(after, { reason: 'recovered-blocked', detail: after.notice ?? 'chain blocked' })
    }
  }

  /** Read one child Session's terminal turn, treating an unavailable child as interrupted. */
  private async inspectChild(task: ChainTaskState): Promise<SubagentResult> {
    if (task.childSessionId === undefined) return this.interruptedResult()
    const child = this.ctx.sessions.get(task.childSessionId)
    if (child === undefined) return this.interruptedResult()
    let end: SessionEvent | undefined
    try {
      const events = await child.readEvents()
      end = events.findLast(event => event.type === 'turn/end')
    } catch (error: unknown) {
      this.ctx.logger.warn(`session-chain: child ${task.childSessionId} could not be read: ${errorMessage(error)}`)
      return this.interruptedResult()
    }
    if (end === undefined) return this.interruptedResult()
    const kind = end.data.reason.kind
    const stopReason = recoveredStopReason(kind)
    return { output: [], stopReason, diagnostic: `recovered turn end: ${kind}` }
  }

  /** Result for a child that cannot be inspected after a restart. */
  private interruptedResult(): SubagentResult {
    return { output: [], stopReason: 'aborted', diagnostic: 'interrupted by restart' }
  }

  /** Resolve one raw task identity or fail. */
  private requireTaskId(raw: string): ChainTaskId {
    const task = this.state().tasks.find(candidate => candidate.id === raw)
    if (task === undefined) {
      throw new SessionChainError(`task "${raw}" is not in chain "${this.chainId}"`, 'CHAIN_INVALID_REQUEST')
    }
    return task.id
  }

  /** Resolve one task or fail. */
  private requireTask(chain: ChainState, taskId: ChainTaskId): ChainTaskState {
    const task = chain.tasks.find(candidate => candidate.id === taskId)
    if (task === undefined) {
      throw new SessionChainError(`task "${taskId}" is not in chain "${this.chainId}"`, 'CHAIN_INVALID_REQUEST')
    }
    return task
  }

  /** Render one child prompt, substituting dependency handoff and retry context. */
  private renderPrompt(chain: ChainState, task: ChainTaskState, attempt: number): string {
    const handoff = this.handoff(chain, task)
    let prompt = task.prompt.includes('{{handoff}}')
      ? task.prompt.split('{{handoff}}').join(handoff)
      : task.prompt
    if (attempt > 1) {
      const previous = task.failure?.diagnostic ?? task.failure?.stopReason ?? 'unknown failure'
      prompt = `Retry attempt ${attempt} for task "${task.id}". The previous attempt failed: ${previous}\n\n${prompt}`
    }
    return prompt
  }

  /** Bounded account of the task's dependency results. */
  private handoff(chain: ChainState, task: ChainTaskState): string {
    const parts: string[] = []
    for (const dependency of task.dependsOn) {
      const dep = chain.tasks.find(candidate => candidate.id === dependency)
      if (dep === undefined) continue
      const account = dep.result?.summary ?? dep.failure?.diagnostic ?? dep.failure?.stopReason ?? dep.status
      const child = dep.childSessionId === undefined ? '' : `, child ${dep.childSessionId}`
      parts.push(`- ${dep.id} (${dep.status}${child}): ${account}`)
    }
    if (parts.length === 0) return '(no previous task results)'
    return truncate(parts.join('\n'), this.config.handoffChars)
  }

  /** Wake the manager with one bounded chain notice. */
  private signal(chain: ChainState, payload: SignalPayload): void {
    if (this.disposed || this.aborted) return
    if (this.ctx.agents.get(this.manager.session.id) !== this.manager) return
    const detail = payload.detail === undefined ? '' : ` ${payload.detail}`
    const taskPart = payload.taskId === undefined ? '' : ` at task "${payload.taskId}"`
    const text = `Chain "${chain.title}" is ${chain.status}${taskPart} (${payload.reason}).${detail}`
    this.manager.followup(createUserMessage({
      content: [{ type: 'text', text }],
      source: {
        kind: 'chain-signal',
        form: 'notice',
        summary: boundContextSummary(`Chain "${chain.title}" ${chain.status}${taskPart}`),
        chainId: this.chainId,
        status: chain.status,
        ...payload.taskId === undefined ? {} : { taskId: payload.taskId },
      },
    }))
  }
}
