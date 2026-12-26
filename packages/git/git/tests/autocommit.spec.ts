/** Auto-commit consumer: turn-end events schedule one debounced commit per workspace. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import type { Session, SessionEvent, SessionHeader } from '@deepseek-ai/dsh-session'
import { SessionId, SessionSeq } from '@deepseek-ai/dsh-session'
import type { Workspace, WorkspaceGitBinding, WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import { installAutoCommit } from '../src/autocommit.ts'
import { GitService } from '../src/service.ts'
import type {
  GitCommit,
  GitCommitRequest,
  GitCommitResult,
  GitPushRequest,
  GitRepository,
  GitStatus,
} from '../src/types.ts'

// Mock realpath to resolve immediately, avoiding real IO interaction with fake timers.
vi.mock('node:fs/promises', () => ({
  realpath: (path: string) => Promise.resolve(path),
}))

const cwd = process.cwd()

/** A status view with the given working-tree changes. */
function makeStatus(changes: GitStatus['changes'], branch = 'main'): GitStatus {
  return {
    repository: { root: cwd, gitDir: `${cwd}/.git`, branch, remote: 'git@github.com:org/repo.git' },
    clean: changes.length === 0,
    ahead: 0,
    behind: 0,
    changes,
  }
}

/** Git service double that records commits and returns a scripted status. */
class StubGitService extends GitService {
  // Public: the Cordis service proxy forwards public fields but not `#private` ones.
  readonly statusResult: GitStatus | undefined
  readonly commits: GitCommitRequest[] = []
  readonly pushes: GitPushRequest[] = []
  pushError: Error | undefined

  constructor(ctx: Context, statusResult: GitStatus | undefined) {
    super(ctx)
    this.statusResult = statusResult
  }

  async discover(): Promise<GitRepository | undefined> {
    return undefined
  }

  async bind(): Promise<GitRepository> {
    throw new Error('bind is not stubbed')
  }

  async status(): Promise<GitStatus | undefined> {
    return this.statusResult
  }

  async commit(request: GitCommitRequest): Promise<GitCommitResult> {
    this.commits.push(request)
    const commit: GitCommit = {
      oid: 'f0e1d2c3b4a5968778695a4b3c2d1e0f19283746',
      shortOid: 'f0e1d2c',
      message: request.message,
      author: 'DeepSeek Harness',
      timestamp: '2026-01-01T00:00:00.000Z',
    }
    return { committed: true, commit }
  }

  async log(): Promise<readonly GitCommit[]> {
    return []
  }

  async listBranches(): Promise<readonly string[]> {
    return []
  }

  async checkout(): Promise<GitRepository> {
    throw new Error('checkout is not stubbed')
  }

  async promote(): Promise<GitRepository> {
    throw new Error('promote is not stubbed')
  }

  async push(request: GitPushRequest): Promise<void> {
    this.pushes.push(request)
    if (this.pushError !== undefined) throw this.pushError
  }
}

function makeBinding(autoCommit: boolean, autoPush = false, activeBranch = 'main'): WorkspaceGitBinding {
  return {
    remote: 'git@github.com:org/repo.git',
    branches: [activeBranch],
    activeBranch,
    autoCommit,
    autoPush,
    sessionFullAccess: true,
    boundAt: '2026-01-01T00:00:00.000Z',
  }
}

function makeWorkspace(git: WorkspaceGitBinding | undefined): Workspace {
  const path: string = cwd
  return { path, git } as Workspace
}

function makeSession(): Session {
  const header: SessionHeader = {
    version: 4,
    id: SessionId('session-1'),
    createdAt: 0,
    isSeeded: false,
    cwd,
  }
  return {
    id: header.id,
    header,
    requestHeader: () => ({ config: { provider: 'deepseek', model: 'chat' } }),
  } as Session
}

function makeTurnEnd(turn: number): SessionEvent {
  return {
    type: 'turn/end',
    seq: SessionSeq(1),
    time: 0,
    data: { turn, reason: { kind: 'completed' } },
  }
}

/** Services the planner may read beside git and the workspace registry. */
interface PlanServices {
  llm?: unknown
  gateway?: unknown
}

/** A context whose git and workspace registry services are test doubles. */
function makeContext(status: GitStatus | undefined, workspace: Workspace | undefined, services: PlanServices = {}) {
  const ctx = new Context()
  const git = new StubGitService(ctx, status)
  const registry = { list: () => (workspace === undefined ? [] : [workspace]) } as WorkspaceRegistry
  if (services.llm !== undefined) ctx.provide('llm', services.llm)
  if (services.gateway !== undefined) ctx.provide('modelGatewaySettings', services.gateway)
  return { ctx, git, registry }
}

/** LLM double returning one scripted text reply per live route. */
class StubLlm {
  /** Provider/model pairs attempted, in order. */
  readonly used: string[] = []
  /** Reasoning effort passed to the dispatched request, per attempt. */
  readonly efforts: (string | undefined)[] = []
  /** Output budgets passed to the dispatched request, per attempt. */
  readonly budgets: (number | undefined)[] = []

  constructor(
    private readonly text: string,
    private readonly failing: ReadonlySet<string> = new Set(),
    private readonly reasoningEfforts: readonly string[] = [],
  ) {}

  listProviders(): { id: string; name: string }[] {
    return [{ id: 'deepseek', name: 'DeepSeek' }, { id: 'openai', name: 'OpenAI' }]
  }

  async prepareCall(
    config: { provider: string; model: string; maxTokens?: number; reasoningEffort?: string },
    _signal: AbortSignal | undefined,
    configure?: (
      controls: { maxTokens?: number; reasoningEffort?: string },
      model: { reasoning?: { efforts: readonly { id: string; name: string }[] } },
    ) => { maxTokens?: number; reasoningEffort?: string },
  ): Promise<{
    config: { provider: string; model: string; maxTokens?: number; reasoningEffort?: string }
    stream: (options: { provider: string; model: string }) => AsyncIterable<StreamChunk>
  }> {
    const { provider, model, ...controls } = config
    const info = this.reasoningEfforts.length === 0
      ? {}
      : { reasoning: { efforts: this.reasoningEfforts.map(id => ({ id, name: id })) } }
    const resolved = configure === undefined ? controls : configure(controls, info)
    return { config: { provider, model, ...resolved }, stream: options => this.stream(options) }
  }

  async *stream(options: { provider: string; model: string; reasoningEffort?: string; maxTokens?: number }): AsyncIterable<StreamChunk> {
    const route = `${options.provider}/${options.model}`
    this.used.push(route)
    this.efforts.push(options.reasoningEffort)
    this.budgets.push(options.maxTokens)
    if (this.failing.has(route)) throw new Error(`${route} is down`)
    yield { type: 'text-delta', index: 0, text: this.text }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

/** Gateway settings double carrying a two-route routing table. */
const GATEWAY = {
  current: () => ({
    enabled: true,
    routing: [
      { zone: 'workspace', provider: 'deepseek', model: 'chat' },
      { zone: 'workspace', provider: 'openai', model: 'gpt' },
    ],
  }),
}

const twoChanges: GitStatus['changes'] = [
  { path: 'a.txt', state: 'modified', staged: false },
  { path: 'b.txt', state: 'added', staged: false },
]

afterEach(() => {
  vi.useRealTimers()
})

describe('installAutoCommit', () => {
  it('commits once after the debounce window when a bound workspace has changes', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus(twoChanges), makeWorkspace(makeBinding(true)))
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    // The async event handler awaits realpath; flush microtasks so it
    // registers the debounce setTimeout before we advance time.
    await vi.advanceTimersByTimeAsync(0)

    expect(git.commits).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(2_000)
    expect(git.commits).toEqual([{ directory: cwd, message: 'dsh: turn 3 — 2 file(s) changed' }])

    stop()
  })

  it('pushes the active branch after committing when the binding enables auto-push', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus(twoChanges), makeWorkspace(makeBinding(true, true)))
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toHaveLength(1)
    expect(git.pushes).toEqual([{ directory: cwd, branch: 'main' }])
    stop()
  })

  it('does not push when the binding has auto-push disabled', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus(twoChanges), makeWorkspace(makeBinding(true, false)))
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toHaveLength(1)
    expect(git.pushes).toHaveLength(0)
    stop()
  })

  it('pushes the branch the commit landed on when a manual checkout moved it', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(
      makeStatus(twoChanges, 'scratch'),
      makeWorkspace(makeBinding(true, true, 'main')),
    )
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.pushes).toEqual([{ directory: cwd, branch: 'scratch' }])
    stop()
  })

  it('commits but does not push from a detached HEAD', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(
      makeStatus(twoChanges, 'HEAD'),
      makeWorkspace(makeBinding(true, true)),
    )
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toHaveLength(1)
    expect(git.pushes).toHaveLength(0)
    stop()
  })

  it('keeps the commit when the push is rejected', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus(twoChanges), makeWorkspace(makeBinding(true, true)))
    git.pushError = new Error('non-fast-forward')
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toHaveLength(1)
    expect(git.pushes).toHaveLength(1)
    stop()
  })

  it('collapses consecutive turns into the latest one', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus(twoChanges), makeWorkspace(makeBinding(true)))
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    // Emit both turns back-to-back. Both handlers suspend at await realpath.
    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    ctx.emit('session/event', makeSession(), makeTurnEnd(4))

    // Flush microtasks: both handlers resume. Handler for turn 4 clears
    // turn 3's timer and registers its own.
    await vi.advanceTimersByTimeAsync(0)

    // Advance past the debounce window. Only the collapsed turn 4 timer fires.
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toEqual([{ directory: cwd, message: 'dsh: turn 4 — 2 file(s) changed' }])
    stop()
  })

  it('does nothing when the binding has autoCommit disabled', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus(twoChanges), makeWorkspace(makeBinding(false)))
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toHaveLength(0)
    stop()
  })

  it('does nothing when the workspace has no git binding', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus(twoChanges), makeWorkspace(undefined))
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toHaveLength(0)
    stop()
  })

  it('does nothing when the working tree is clean', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus([]), makeWorkspace(makeBinding(true)))
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toHaveLength(0)
    stop()
  })

  it('ignores events that are not turn/end', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus(twoChanges), makeWorkspace(makeBinding(true)))
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), {
      type: 'step/end',
      seq: SessionSeq(1),
      time: 0,
      data: { turn: 3, step: 1 },
    })
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toHaveLength(0)
    stop()
  })

  it('canceling the returned cleanup drops a pending commit', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(makeStatus(twoChanges), makeWorkspace(makeBinding(true)))
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'template',
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0) // flush microtasks to register the timer
    stop()
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toHaveLength(0)
  })

  it('commits an AI plan as grouped commits carrying the session id', async () => {
    vi.useFakeTimers()
    const plan = JSON.stringify([
      { module: 'git', paths: ['a.txt'], message: 'Add push support' },
      { module: 'workspace', paths: ['b.txt'], message: 'Record the promotion chain' },
    ])
    const llm = new StubLlm(plan)
    const { ctx, git, registry } = makeContext(
      makeStatus(twoChanges),
      makeWorkspace(makeBinding(true)),
      { llm },
    )
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'ai',
      planTimeoutMs: 5_000,
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toEqual([
      { directory: cwd, message: 'Add push support\n\nSession: session-1', paths: ['a.txt'] },
      { directory: cwd, message: 'Record the promotion chain\n\nSession: session-1', paths: ['b.txt'] },
    ])
    stop()
  })

  it('commits paths the plan omits with the turn template', async () => {
    vi.useFakeTimers()
    const plan = JSON.stringify([{ module: 'git', paths: ['a.txt'], message: 'Add push support' }])
    const { ctx, git, registry } = makeContext(
      makeStatus(twoChanges),
      makeWorkspace(makeBinding(true)),
      { llm: new StubLlm(plan) },
    )
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'ai',
      planTimeoutMs: 5_000,
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toEqual([
      { directory: cwd, message: 'Add push support\n\nSession: session-1', paths: ['a.txt'] },
      { directory: cwd, message: 'dsh: turn 3 — 1 file(s) not covered by the AI plan', paths: ['b.txt'] },
    ])
    stop()
  })

  it('retries a failed route on the next model-gateway route', async () => {
    vi.useFakeTimers()
    const plan = JSON.stringify([{ module: 'git', paths: ['a.txt', 'b.txt'], message: 'Group both files' }])
    const llm = new StubLlm(plan, new Set(['deepseek/chat']))
    const { ctx, git, registry } = makeContext(
      makeStatus(twoChanges),
      makeWorkspace(makeBinding(true)),
      { llm, gateway: GATEWAY },
    )
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'ai',
      planAttempts: 3,
      planTimeoutMs: 5_000,
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(llm.used).toEqual(['deepseek/chat', 'openai/gpt'])
    expect(git.commits).toEqual([
      { directory: cwd, message: 'Group both files\n\nSession: session-1', paths: ['a.txt', 'b.txt'] },
    ])
    stop()
  })

  it('falls back to the turn template when every planning attempt fails', async () => {
    vi.useFakeTimers()
    const { ctx, git, registry } = makeContext(
      makeStatus(twoChanges),
      makeWorkspace(makeBinding(true)),
      { llm: new StubLlm('', new Set(['deepseek/chat'])) },
    )
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'ai',
      planAttempts: 1,
      planTimeoutMs: 5_000,
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(git.commits).toEqual([{ directory: cwd, message: 'dsh: turn 3 — 2 file(s) changed' }])
    stop()
  })

  it('runs the planning call at the route\'s least reasoning effort with a plan-sized budget', async () => {
    vi.useFakeTimers()
    const plan = JSON.stringify([{ module: 'git', paths: ['a.txt', 'b.txt'], message: 'Group both files' }])
    const llm = new StubLlm(plan, new Set(), ['off', 'low', 'high', 'max'])
    const { ctx, git, registry } = makeContext(
      makeStatus(twoChanges),
      makeWorkspace(makeBinding(true)),
      { llm },
    )
    const stop = installAutoCommit(ctx, registry, {
      enabled: true,
      debounceMs: 2_000,
      authorName: 'DeepSeek Harness',
      authorEmail: 'dsh@localhost',
      message: 'ai',
      planTimeoutMs: 5_000,
    })

    ctx.emit('session/event', makeSession(), makeTurnEnd(3))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2_000)

    expect(llm.efforts).toEqual(['off'])
    expect(llm.budgets).toEqual([8192])
    expect(git.commits).toEqual([
      { directory: cwd, message: 'Group both files\n\nSession: session-1', paths: ['a.txt', 'b.txt'] },
    ])
    stop()
  })
})
