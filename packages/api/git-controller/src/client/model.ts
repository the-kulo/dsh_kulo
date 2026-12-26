/**
 * Client-side git panel state model: holds the current GitStatusView and
 * manages workspace identity tracking for the stream.
 */

import { isRemoteFailure } from '@deepseek-ai/dsh-api-gateway/client'
// Type-only: pulls the generated `ctx.remote.git` namespace into this program.
import type {} from '@deepseek-ai/dsh-api-git-controller/remote'
import { notifySubscribers } from '@deepseek-ai/dsh-client-store'
import type {
  RemoteFailure,
  RemoteStreamHandle,
  TypertClientRemote,
} from '@deepseek-ai/dsh-typert-protocol'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import type { GitBindInput, GitSetBranchesInput, GitStatusView } from '../types.ts'

/** Complete generated `ctx.remote.git` namespace. */
export type GitRemote = TypertClientRemote['git']

/** Panel lifecycle phase. */
export type GitPanelPhase = 'idle' | 'loading' | 'ready' | 'error'

/** Immutable client git panel state. */
export interface GitPanelSnapshot {
  readonly workspaceId: WorkspaceId | undefined
  readonly status: GitPanelPhase
  readonly view: GitStatusView | undefined
  readonly error: string | undefined
}

/**
 * Owns the client git panel projection, updated by the stream and unary
 * command echoes.
 */
export class GitPanelModel {
  private workspaceId: WorkspaceId | undefined
  private phase: GitPanelPhase = 'idle'
  private view: GitStatusView | undefined
  private error: string | undefined
  private readonly listeners = new Set<() => void>()
  private snapshotCache: GitPanelSnapshot
  private snapshotDirty = false
  private notificationPending = false
  private notificationScheduled = false
  private notificationGeneration = 0

  /** @param remote - captured `ctx.remote.git` namespace, stable across fiber remounts. */
  constructor(private readonly remote: GitRemote) {
    this.snapshotCache = this.buildSnapshot()
  }

  /** Set the active workspace identity; clears the current view. */
  setWorkspace(workspaceId: WorkspaceId): void {
    if (this.workspaceId === workspaceId) return
    this.workspaceId = workspaceId
    this.view = undefined
    this.phase = 'loading'
    this.error = undefined
    this.invalidate()
  }

  /** Install a status view from the watch stream. */
  installView(view: GitStatusView): void {
    this.view = view
    this.phase = 'ready'
    this.error = undefined
    this.invalidate()
  }

  /** Report a stream or command error to the panel. */
  setError(message: string): void {
    this.phase = 'error'
    this.error = message
    this.invalidate()
  }

  /** Set the panel to loading state. */
  setLoading(): void {
    this.phase = 'loading'
    this.error = undefined
    this.invalidate()
  }

  /**
   * Read the cached state, rebuilding it first when necessary.
   * @returns the current stable git panel snapshot.
   */
  getSnapshot(): GitPanelSnapshot {
    this.refreshSnapshot()
    return this.snapshotCache
  }

  /**
   * Subscribe to panel state invalidation.
   * @param listener - invalidation callback.
   * @returns unsubscribe function.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * Map a RemoteFailure to a readable error message and publish it.
   * @param failure - the remote failure.
   * @param context - what was being attempted.
   * @returns an Error for the caller to throw.
   */
  handleRemoteFailure(failure: RemoteFailure, context: string): Error {
    const message = `git ${context} failed: ${failure.code}: ${failure.message}`
    this.setError(message)
    return new Error(message)
  }

  /**
   * Handle a terminal stream or protocol failure.
   * @param error - the failure.
   */
  handleStreamFailure(error: unknown): void {
    if (!isRemoteFailure(error)) {
      this.setError(error instanceof Error ? error.message : 'git stream failed')
      return
    }
    this.setError(`${error.code}: ${error.message}`)
  }

  // -- remote delegation ---------------------------------------------------

  /**
   * Fetch the current git status for a workspace.
   * @param workspaceId - target workspace.
   * @returns the resolved status view.
   */
  async status(workspaceId: WorkspaceId): Promise<GitStatusView> {
    const result = await this.remote.status({ workspaceId })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'status')
  }

  /**
   * Bind a workspace to a remote git repository.
   * @param workspaceId - target workspace.
   * @param input - remote URL, branch, and auto-commit policy.
   * @returns the fresh status view after binding.
   */
  async bind(workspaceId: WorkspaceId, input: GitBindInput): Promise<GitStatusView> {
    const result = await this.remote.bind({ workspaceId, ...input })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'bind')
  }

  /**
   * Remove the git binding from a workspace.
   * @param workspaceId - target workspace.
   * @returns the status view after unbinding.
   */
  async unbind(workspaceId: WorkspaceId): Promise<GitStatusView> {
    const result = await this.remote.unbind({ workspaceId })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'unbind')
  }

  /**
   * Update only the auto-commit policy of an existing binding.
   * @param workspaceId - target workspace.
   * @param autoCommit - new auto-commit policy.
   * @returns the status view after the update.
   */
  async setAutoCommit(workspaceId: WorkspaceId, autoCommit: boolean): Promise<GitStatusView> {
    const result = await this.remote.setAutoCommit({ workspaceId, autoCommit })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'setAutoCommit')
  }

  /**
   * Update only the auto-push policy of an existing binding.
   * @param workspaceId - target workspace.
   * @param autoPush - new auto-push policy.
   * @returns the status view after the update.
   */
  async setAutoPush(workspaceId: WorkspaceId, autoPush: boolean): Promise<GitStatusView> {
    const result = await this.remote.setAutoPush({ workspaceId, autoPush })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'setAutoPush')
  }

  /**
   * Update only the session full-access policy of an existing binding.
   * @param workspaceId - target workspace.
   * @param sessionFullAccess - new session full-access policy.
   * @returns the status view after the update.
   */
  async setSessionFullAccess(workspaceId: WorkspaceId, sessionFullAccess: boolean): Promise<GitStatusView> {
    const result = await this.remote.setSessionFullAccess({ workspaceId, sessionFullAccess })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'setSessionFullAccess')
  }

  /**
   * Update only the remote URL of an existing binding.
   * @param workspaceId - target workspace.
   * @param remote - new origin URL.
   * @returns the status view after the update.
   */
  async setRemote(workspaceId: WorkspaceId, remote: string): Promise<GitStatusView> {
    const result = await this.remote.setRemote({ workspaceId, remote })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'setRemote')
  }

  /**
   * Stage all changes and commit with the given message.
   * @param workspaceId - target workspace.
   * @param message - commit message.
   * @returns the status view after committing.
   */
  async commit(workspaceId: WorkspaceId, message: string): Promise<GitStatusView> {
    const result = await this.remote.commit({ workspaceId, message })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'commit')
  }

  /**
   * Promote the active branch into the next branch of the chain.
   * @param workspaceId - target workspace.
   * @returns the status view after the promotion.
   */
  async promote(workspaceId: WorkspaceId): Promise<GitStatusView> {
    const result = await this.remote.promote({ workspaceId })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'promote')
  }

  /**
   * Publish the active branch of a bound workspace.
   * @param workspaceId - target workspace.
   * @returns the status view after the push.
   */
  async push(workspaceId: WorkspaceId): Promise<GitStatusView> {
    const result = await this.remote.push({ workspaceId })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'push')
  }

  /**
   * Check out another branch of the promotion chain.
   * @param workspaceId - target workspace.
   * @param branch - a branch on the chain.
   * @returns the status view after the checkout.
   */
  async checkoutBranch(workspaceId: WorkspaceId, branch: string): Promise<GitStatusView> {
    const result = await this.remote.checkoutBranch({ workspaceId, branch })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'checkoutBranch')
  }

  /**
   * Replace the promotion chain, keeping the active branch when it stays.
   * @param workspaceId - target workspace.
   * @param input - the new chain and the active branch to keep.
   * @returns the status view after the update.
   */
  async setBranches(workspaceId: WorkspaceId, input: GitSetBranchesInput): Promise<GitStatusView> {
    const result = await this.remote.setBranches({ workspaceId, ...input })
    if (result.ok) {
      this.installView(result.value)
      return result.value
    }
    throw this.handleRemoteFailure(result.error, 'setBranches')
  }

  /**
   * Open a reconnecting status watch stream for one workspace.
   * @param workspaceId - target workspace.
   * @param signal - generation cancellation.
   * @returns the generated stream handle.
   */
  watch(workspaceId: WorkspaceId, signal?: AbortSignal): RemoteStreamHandle<GitStatusView, never> {
    return this.remote.watch({ workspaceId }, signal)
  }

  private buildSnapshot(): GitPanelSnapshot {
    return {
      workspaceId: this.workspaceId,
      status: this.phase,
      view: this.view,
      error: this.error,
    }
  }

  private refreshSnapshot(): void {
    if (!this.snapshotDirty) return
    this.snapshotDirty = false
    this.snapshotCache = this.buildSnapshot()
  }

  private invalidate(immediate = false): void {
    this.snapshotDirty = true
    this.notificationPending = true
    if (immediate) {
      this.notificationGeneration++
      this.notificationScheduled = false
      this.flush()
      return
    }
    if (this.notificationScheduled) return
    this.notificationScheduled = true
    const generation = ++this.notificationGeneration
    queueMicrotask(() => {
      if (generation !== this.notificationGeneration) return
      this.notificationScheduled = false
      this.flush()
    })
  }

  private flush(): void {
    if (!this.notificationPending || this.listeners.size === 0) return
    this.notificationPending = false
    this.refreshSnapshot()
    notifySubscribers(this.listeners, '[git-controller]')
  }
}
