/** Host GitController behavior: view projection, error mapping, and the watch feed. */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { GitService } from '@deepseek-ai/dsh-git'
import type {
  GitBindRequest,
  GitCheckoutRequest,
  GitCommit,
  GitCommitRequest,
  GitCommitResult,
  GitPromoteRequest,
  GitPushRequest,
  GitSetRemoteRequest,
  GitRepository,
  GitStatus,
} from '@deepseek-ai/dsh-git'
import { GitCommandError, GitNotRepositoryError, GitArgumentError, GitPromotionConflictError, GitUnavailableError } from '@deepseek-ai/dsh-git'
import type { Workspace, WorkspaceGitBinding, WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import { WorkspaceGitUnboundError, WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { GitController } from '../src/index.ts'

const cwd = process.cwd()
const workspaceId = WorkspaceId('ws-1')
const signal = new AbortController().signal

function binding(autoCommit = true, autoPush = false, sessionFullAccess = true): WorkspaceGitBinding {
  return {
    remote: 'git@github.com:org/repo.git',
    branches: ['main'],
    activeBranch: 'main',
    autoCommit,
    autoPush,
    sessionFullAccess,
    boundAt: '2026-01-01T00:00:00.000Z',
  }
}

function status(changes: GitStatus['changes']): GitStatus {
  return {
    repository: { root: cwd, gitDir: `${cwd}/.git`, branch: 'main', remote: 'git@github.com:org/repo.git' },
    clean: changes.length === 0,
    ahead: 1,
    behind: 2,
    changes,
  }
}

/** Workspace double that records entity mutations. */
function makeWorkspace(initialGit: WorkspaceGitBinding | undefined, calls: string[]): Workspace {
  let mutableGit: WorkspaceGitBinding | undefined = initialGit
  const workspace = {
    path: cwd,
    get git() { return mutableGit },
    async bindGit(input: Omit<WorkspaceGitBinding, 'boundAt'>): Promise<WorkspaceGitBinding> {
      calls.push('bindGit')
      mutableGit = { ...input, boundAt: '2026-01-01T00:00:00.000Z' }
      return mutableGit
    },
    async unbindGit(): Promise<void> {
      calls.push('unbindGit')
      mutableGit = undefined
    },
    async setGitAutoCommit(autoCommit: boolean): Promise<void> {
      calls.push('setGitAutoCommit')
      if (mutableGit === undefined) throw new WorkspaceGitUnboundError()
      mutableGit = { ...mutableGit, autoCommit }
    },
    async setGitAutoPush(autoPush: boolean): Promise<void> {
      calls.push('setGitAutoPush')
      if (mutableGit === undefined) throw new WorkspaceGitUnboundError()
      mutableGit = { ...mutableGit, autoPush }
    },
    async setGitSessionFullAccess(sessionFullAccess: boolean): Promise<void> {
      calls.push('setGitSessionFullAccess')
      if (mutableGit === undefined) throw new WorkspaceGitUnboundError()
      mutableGit = { ...mutableGit, sessionFullAccess }
    },
    async setGitBranches(branches: readonly string[], activeBranch?: string): Promise<void> {
      calls.push('setGitBranches')
      if (mutableGit !== undefined) {
        const current = mutableGit.activeBranch
        const fallback = branches[0]
        mutableGit = { ...mutableGit, branches: [...branches], activeBranch: activeBranch ?? (fallback ?? current) }
      }
    },
    async setActiveBranch(branch: string): Promise<void> {
      calls.push('setActiveBranch')
      if (mutableGit !== undefined) mutableGit = { ...mutableGit, activeBranch: branch }
    },
    async setGitRemote(remote: string): Promise<void> {
      calls.push('setGitRemote')
      if (mutableGit !== undefined) mutableGit = { ...mutableGit, remote }
    },
  } as Workspace
  return workspace
}

/** Registry double returning one workspace. */
function makeRegistry(workspace: Workspace | undefined): Pick<WorkspaceRegistry, 'get'> {
  return { get: (_id: WorkspaceId) => workspace }
}

/** Git capability double with scripted results and recorded calls. */
class StubGitService extends GitService {
  statusResult: GitStatus | undefined = undefined
  statusError: Error | undefined = undefined
  bindError: Error | undefined = undefined
  promoteError: Error | undefined = undefined
  logResult: readonly GitCommit[] = []
  commitResult: GitCommitResult = {
    committed: true,
    commit: {
      oid: 'f0e1d2c3b4a5968778695a4b3c2d1e0f19283746',
      shortOid: 'f0e1d2c',
      message: 'committed',
      author: 'DeepSeek Harness',
      timestamp: '2026-01-01T00:00:00.000Z',
    },
  }

  readonly binds: GitBindRequest[] = []
  readonly commits: GitCommitRequest[] = []
  readonly promotes: GitPromoteRequest[] = []
  readonly checkouts: GitCheckoutRequest[] = []
  readonly pushes: GitPushRequest[] = []
  readonly remoteUpdates: GitSetRemoteRequest[] = []
  setRemoteError: Error | undefined = undefined

  constructor(ctx: Context) {
    super(ctx)
  }

  async discover(): Promise<GitRepository | undefined> {
    return undefined
  }

  async bind(request: GitBindRequest): Promise<GitRepository> {
    if (this.bindError !== undefined) throw this.bindError
    this.binds.push(request)
    return {
      root: request.directory,
      gitDir: `${request.directory}/.git`,
      branch: request.branch,
      remote: request.remote,
    }
  }

  async commit(request: GitCommitRequest): Promise<GitCommitResult> {
    this.commits.push(request)
    return this.commitResult
  }

  async log(): Promise<readonly GitCommit[]> {
    return this.logResult
  }

  async status(): Promise<GitStatus | undefined> {
    if (this.statusError !== undefined) throw this.statusError
    return this.statusResult
  }

  async listBranches(): Promise<readonly string[]> {
    return []
  }

  async checkout(request: GitCheckoutRequest): Promise<GitRepository> {
    this.checkouts.push(request)
    return {
      root: request.directory,
      gitDir: `${request.directory}/.git`,
      branch: request.branch,
      remote: 'git@github.com:org/repo.git',
    }
  }

  async promote(request: GitPromoteRequest): Promise<GitRepository> {
    if (this.promoteError !== undefined) throw this.promoteError
    this.promotes.push(request)
    return {
      root: request.directory,
      gitDir: `${request.directory}/.git`,
      branch: request.to,
      remote: 'git@github.com:org/repo.git',
    }
  }

  async push(request: GitPushRequest): Promise<void> {
    this.pushes.push(request)
  }

  async setRemote(request: GitSetRemoteRequest): Promise<void> {
    if (this.setRemoteError !== undefined) throw this.setRemoteError
    this.remoteUpdates.push(request)
  }
}

function makeController(workspace: Workspace | undefined) {
  const ctx = new Context()
  const git = new StubGitService(ctx)
  ctx.provide('workspaceRegistry', makeRegistry(workspace))
  const controller = new GitController(ctx, {})
  return { ctx, git, controller }
}

const oneChange: GitStatus['changes'] = [
  { path: 'a.txt', state: 'modified', staged: false },
]

describe('GitController', () => {
  it('projects status, binding, and changes for a bound workspace', async () => {
    const calls: string[] = []
    const { git, controller } = makeController(makeWorkspace(binding(), calls))
    git.statusResult = status(oneChange)

    const view = await controller.status({ workspaceId }, signal)

    expect(view.bound).toBe(true)
    expect(view.repository).toEqual({ root: cwd, branch: 'main', remote: 'git@github.com:org/repo.git' })
    expect(view.binding).toEqual(binding())
    expect(view.clean).toBe(false)
    expect(view.ahead).toBe(1)
    expect(view.behind).toBe(2)
    expect(view.changes).toEqual([{ path: 'a.txt', state: 'modified', staged: false }])
    expect(view.commits).toEqual([])
  })

  it('reports an unbound workspace without a repository as clean', async () => {
    const { git, controller } = makeController(makeWorkspace(undefined, []))
    git.statusResult = undefined

    const view = await controller.status({ workspaceId }, signal)

    expect(view.bound).toBe(false)
    expect(view.repository).toBeUndefined()
    expect(view.clean).toBe(true)
    expect(view.changes).toEqual([])
  })

  it('binds through the git service and records the workspace binding', async () => {
    const calls: string[] = []
    const workspace = makeWorkspace(undefined, calls)
    const { git, controller } = makeController(workspace)
    git.statusResult = status(oneChange)

    const view = await controller.bind({ workspaceId,
      remote: 'git@github.com:org/repo.git',
      branch: 'main',
      autoCommit: true,
    }, signal)

    expect(git.binds).toEqual([{ directory: cwd, remote: 'git@github.com:org/repo.git', branch: 'main' }])
    expect(calls).toContain('bindGit')
    expect(view.bound).toBe(true)
    expect(view.binding?.remote).toBe('git@github.com:org/repo.git')
  })

  it('unbinds the workspace binding', async () => {
    const calls: string[] = []
    const { controller } = makeController(makeWorkspace(binding(), calls))
    const view = await controller.unbind({ workspaceId }, signal)

    expect(calls).toContain('unbindGit')
    expect(view.bound).toBe(false)
  })

  it('updates only the auto-commit policy', async () => {
    const calls: string[] = []
    const workspace = makeWorkspace(binding(true), calls)
    const { controller } = makeController(workspace)

    const view = await controller.setAutoCommit({ workspaceId, autoCommit: false }, signal)

    expect(calls).toContain('setGitAutoCommit')
    expect(view.binding?.autoCommit).toBe(false)
    expect(view.binding?.remote).toBe('git@github.com:org/repo.git')
    expect(workspace.git?.autoCommit).toBe(false)
  })

  it('commits with the workspace directory and message', async () => {
    const { git, controller } = makeController(makeWorkspace(binding(), []))
    git.statusResult = status(oneChange)

    await controller.commit({ workspaceId, message: 'manual commit' }, signal)

    expect(git.commits).toEqual([{ directory: cwd, message: 'manual commit' }])
  })

  it('setRemote re-points the origin without touching branches', async () => {
    const calls: string[] = []
    const workspace = makeWorkspace(binding(), calls)
    const { git, controller } = makeController(workspace)
    git.statusResult = status([])

    const view = await controller.setRemote({ workspaceId, remote: 'git@gitlab.com:org/next.git' }, signal)

    expect(git.remoteUpdates).toEqual([{ directory: cwd, remote: 'git@gitlab.com:org/next.git' }])
    expect(calls).toContain('setGitRemote')
    expect(view.binding?.remote).toBe('git@gitlab.com:org/next.git')
    expect(view.binding?.branches).toEqual(['main'])
    expect(view.binding?.boundAt).toBe('2026-01-01T00:00:00.000Z')
  })

  it('setRemote rejects an unbound workspace', async () => {
    const { controller } = makeController(makeWorkspace(undefined, []))

    await expect(controller.setRemote({ workspaceId, remote: 'git@gitlab.com:org/next.git' }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/not-bound' })
  })

  it('setRemote maps a git argument failure to git/invalid-remote', async () => {
    const { git, controller } = makeController(makeWorkspace(binding(), []))
    git.setRemoteError = new GitArgumentError('remote URL must not contain whitespace')

    await expect(controller.setRemote({ workspaceId, remote: 'bad remote' }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/invalid-remote' })
  })

  it('binding-only mutations push a fresh view to watch followers', async () => {
    const { controller } = makeController(makeWorkspace(binding(), []))

    const iterator = controller.watch({ workspaceId }, signal)[Symbol.asyncIterator]()
    const first = await iterator.next()
    expect(first.done).toBe(false)

    const pending = iterator.next()
    await controller.setAutoCommit({ workspaceId, autoCommit: false }, signal)
    const second = await pending
    expect(second.done).toBe(false)
    expect(second.value.binding?.autoCommit).toBe(false)

    await iterator.return?.(undefined)
  })

  it('maps a clean tree to git/nothing-to-commit', async () => {
    const { git, controller } = makeController(makeWorkspace(binding(), []))
    git.commitResult = { committed: false }

    await expect(controller.commit({ workspaceId, message: 'empty' }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/nothing-to-commit' })
  })

  it('keeps a not-a-repository status as a clean unbound view', async () => {
    const { git, controller } = makeController(makeWorkspace(binding(), []))
    git.statusError = new GitNotRepositoryError(cwd)

    const view = await controller.status({ workspaceId }, signal)

    expect(view.bound).toBe(true)
    expect(view.repository).toBeUndefined()
    expect(view.clean).toBe(true)
  })

  it('maps a git command failure to git/command-failed', async () => {
    const { git, controller } = makeController(makeWorkspace(binding(), []))
    git.statusError = new GitCommandError(['status'], 1, 'boom')

    await expect(controller.status({ workspaceId }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/command-failed' })
  })

  it('maps an unknown workspace to git/workspace-unknown', async () => {
    const { controller } = makeController(undefined)

    await expect(controller.status({ workspaceId }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/workspace-unknown' })
  })

  it('maps a GitArgumentError to git/invalid-remote', async () => {
    const { git, controller } = makeController(makeWorkspace(undefined, []))
    git.bindError = new GitArgumentError('invalid remote URL')

    await expect(controller.bind({ workspaceId, remote: 'bad', branch: 'main', autoCommit: true }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/invalid-remote' })
  })

  it('maps a GitUnavailableError to git/unavailable', async () => {
    const { git, controller } = makeController(makeWorkspace(undefined, []))
    git.bindError = new GitUnavailableError()

    await expect(controller.bind({ workspaceId, remote: 'git@github.com:org/repo.git', branch: 'main', autoCommit: true }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/unavailable' })
  })

  it('maps a GitNotRepositoryError from bind to git/not-a-repository', async () => {
    const { git, controller } = makeController(makeWorkspace(undefined, []))
    git.bindError = new GitNotRepositoryError(cwd)

    await expect(controller.bind({ workspaceId, remote: 'git@github.com:org/repo.git', branch: 'main', autoCommit: true }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/not-a-repository' })
  })

  it('projects commits from the git log', async () => {
    const { git, controller } = makeController(makeWorkspace(binding(), []))
    git.statusResult = status(oneChange)
    git.logResult = [
      {
        oid: 'f0e1d2c3b4a5968778695a4b3c2d1e0f19283746',
        shortOid: 'f0e1d2c',
        message: 'first commit',
        author: 'DeepSeek Harness',
        timestamp: '2026-01-01T00:00:00.000Z',
      },
    ]

    const view = await controller.status({ workspaceId }, signal)

    expect(view.commits).toEqual([
      { oid: 'f0e1d2c3b4a5968778695a4b3c2d1e0f19283746', shortOid: 'f0e1d2c', message: 'first commit', author: 'DeepSeek Harness', timestamp: '2026-01-01T00:00:00.000Z' },
    ])
  })

  it('streams a baseline and a fresh view on git/changed', async () => {
    const { ctx, git, controller } = makeController(makeWorkspace(binding(), []))
    git.statusResult = status(oneChange)

    const iterator = controller.watch({ workspaceId }, signal)[Symbol.asyncIterator]()
    const first = await iterator.next()
    expect(first.done).toBe(false)
    expect(first.value.changes).toEqual([{ path: 'a.txt', state: 'modified', staged: false }])

    git.statusResult = status([{ path: 'b.txt', state: 'added', staged: true }])
    ctx.emit('git/changed', { directory: cwd })
    const second = await iterator.next()
    expect(second.done).toBe(false)
    expect(second.value.changes).toEqual([{ path: 'b.txt', state: 'added', staged: true }])

    await iterator.return?.(undefined)
  })

  it('rejects watch for an unknown workspace', async () => {
    const { controller } = makeController(undefined)
    const iterator2 = controller.watch({ workspaceId }, signal)[Symbol.asyncIterator]()
    await expect(iterator2.next())
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/workspace-unknown' })
    await iterator2.return?.(undefined)
  })

  it('promote moves the active branch into the next chain entry', async () => {
    const { git, controller } = makeController(makeWorkspace({
      ...binding(),
      branches: ['feature', 'verify', 'stable'],
      activeBranch: 'feature',
    }, []))
    git.statusResult = status([])

    const view = await controller.promote({ workspaceId }, signal)

    expect(git.promotes).toEqual([{ directory: cwd, from: 'feature', to: 'verify' }])
    expect(view.binding?.activeBranch).toBe('verify')
  })

  it('promote throws git/no-promotion-target at the end of the chain', async () => {
    const { controller } = makeController(makeWorkspace({
      ...binding(),
      branches: ['feature', 'verify'],
      activeBranch: 'verify',
    }, []))

    await expect(controller.promote({ workspaceId }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/no-promotion-target' })
  })

  it('promote maps a conflict to git/promotion-conflict', async () => {
    const { git, controller } = makeController(makeWorkspace({
      ...binding(),
      branches: ['feature', 'verify'],
      activeBranch: 'feature',
    }, []))
    git.promoteError = new GitPromotionConflictError({ directory: cwd, from: 'feature', to: 'verify' }, 'conflict')

    await expect(controller.promote({ workspaceId }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/promotion-conflict' })
  })

  it('promote publishes the next branch when auto-push is enabled', async () => {
    const { git, controller } = makeController(makeWorkspace({
      ...binding(true, true),
      branches: ['feature', 'verify'],
      activeBranch: 'feature',
    }, []))
    git.statusResult = status([])

    await controller.promote({ workspaceId }, signal)

    expect(git.promotes).toEqual([{ directory: cwd, from: 'feature', to: 'verify' }])
    expect(git.pushes).toEqual([{ directory: cwd, branch: 'verify' }])
  })

  it('promote does not publish when auto-push is disabled', async () => {
    const { git, controller } = makeController(makeWorkspace({
      ...binding(true, false),
      branches: ['feature', 'verify'],
      activeBranch: 'feature',
    }, []))
    git.statusResult = status([])

    await controller.promote({ workspaceId }, signal)

    expect(git.promotes).toHaveLength(1)
    expect(git.pushes).toHaveLength(0)
  })

  it('push publishes the active branch of a bound workspace', async () => {
    const { git, controller } = makeController(makeWorkspace(binding(true, true), []))
    git.statusResult = status([])

    const view = await controller.push({ workspaceId }, signal)

    expect(git.pushes).toEqual([{ directory: cwd, branch: 'main' }])
    expect(view.bound).toBe(true)
  })

  it('bind records auto-push from the input', async () => {
    const { controller } = makeController(makeWorkspace(undefined, []))

    const view = await controller.bind({ workspaceId,
      remote: 'git@github.com:org/repo.git',
      branch: 'feature',
      branches: ['feature', 'verify', 'stable'],
      autoCommit: true,
      autoPush: true,
    }, signal)

    expect(view.binding?.autoPush).toBe(true)
    expect(view.binding?.branches).toEqual(['feature', 'verify', 'stable'])
  })

  it('bind defaults session full access to true and records an explicit value', async () => {
    const { controller } = makeController(makeWorkspace(undefined, []))

    const defaults = await controller.bind({ workspaceId,
      remote: 'git@github.com:org/repo.git',
      branch: 'main',
      autoCommit: true,
    }, signal)
    expect(defaults.binding?.sessionFullAccess).toBe(true)

    const explicit = await controller.bind({ workspaceId,
      remote: 'git@github.com:org/repo.git',
      branch: 'main',
      autoCommit: true,
      sessionFullAccess: false,
    }, signal)
    expect(explicit.binding?.sessionFullAccess).toBe(false)
  })

  it('setSessionFullAccess updates only the session full-access policy', async () => {
    const calls: string[] = []
    const workspace = makeWorkspace(binding(true, true, true), calls)
    const { controller } = makeController(workspace)

    const view = await controller.setSessionFullAccess({ workspaceId, sessionFullAccess: false }, signal)

    expect(calls).toContain('setGitSessionFullAccess')
    expect(view.binding?.sessionFullAccess).toBe(false)
    expect(view.binding?.autoCommit).toBe(true)
    expect(view.binding?.autoPush).toBe(true)
    expect(workspace.git?.sessionFullAccess).toBe(false)
  })

  it('setSessionFullAccess rejects an unbound workspace', async () => {
    const { controller } = makeController(makeWorkspace(undefined, []))

    await expect(controller.setSessionFullAccess({ workspaceId, sessionFullAccess: false }, signal))
      .rejects.toBeInstanceOf(WorkspaceGitUnboundError)
  })

  it('checkoutBranch switches within the chain', async () => {
    const { git, controller } = makeController(makeWorkspace({
      ...binding(),
      branches: ['feature', 'verify'],
      activeBranch: 'feature',
    }, []))
    git.statusResult = status([])

    const view = await controller.checkoutBranch({ workspaceId, branch: 'verify' }, signal)

    expect(git.checkouts).toEqual([{ directory: cwd, branch: 'verify' }])
    expect(view.binding?.activeBranch).toBe('verify')
  })

  it('checkoutBranch rejects a branch outside the chain', async () => {
    const { controller } = makeController(makeWorkspace(binding(), []))

    await expect(controller.checkoutBranch({ workspaceId, branch: 'other' }, signal))
      .rejects.toMatchObject({ isDSHRemoteError: true, code: 'git/invalid-branch' })
  })

  it('setBranches replaces the promotion chain', async () => {
    const { git, controller } = makeController(makeWorkspace(binding(), []))
    git.statusResult = status([])

    const view = await controller.setBranches({ workspaceId, branches: ['main', 'release'], activeBranch: 'main' }, signal)

    expect(view.binding?.branches).toEqual(['main', 'release'])
    expect(view.binding?.activeBranch).toBe('main')
  })
})
