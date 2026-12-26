/**
 * React-free Client git panel service: workspace-scoped status stream,
 * bind/unbind/commit commands, and a `useSyncExternalStore`-compatible
 * read/subscribe surface.
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import {
  RemoteStream,
  RemoteStreamCarrierError,
  type ClientRemote,
} from '@deepseek-ai/dsh-api-gateway/client'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import type { GitBindInput, GitSetBranchesInput, GitStatusView } from '../types.ts'
import type { GitPanelModel } from './model.ts'
import type { GitPanelSnapshot } from './model.ts'

export type { GitPanelSnapshot as GitPanelView }

/** Client git panel service face. */
export interface IGitPanel {
  /** Current panel state; stable identity between mutations. */
  read(): GitPanelSnapshot
  /** Subscribe to panel-state changes; returns the disposer. */
  subscribe(listener: () => void): () => void
  /** Begin streaming the given workspace; switches away from the previous one. */
  follow(workspaceId: WorkspaceId): Promise<void>
  /** Re-fetch the status from the Host for the current workspace. */
  refresh(): Promise<void>
  /** Bind the current workspace to a remote git repository. */
  bind(input: GitBindInput): Promise<void>
  /** Remove the git binding from the current workspace. */
  unbind(): Promise<void>
  /** Update the auto-commit policy of the current workspace. */
  setAutoCommit(autoCommit: boolean): Promise<void>
  /** Update the auto-push policy of the current workspace. */
  setAutoPush(autoPush: boolean): Promise<void>
  /** Update the session full-access policy of the current workspace. */
  setSessionFullAccess(sessionFullAccess: boolean): Promise<void>
  /** Update the remote URL of the current workspace's binding. */
  setRemote(remote: string): Promise<void>
  /** Stage all changes and commit with the given message. */
  commit(message: string): Promise<void>
  /** Publish the active branch of the current workspace to its remote. */
  push(): Promise<void>
  /** Promote the active branch into the next branch of the chain. */
  promote(): Promise<void>
  /** Check out another branch of the chain. */
  checkoutBranch(branch: string): Promise<void>
  /** Replace the promotion chain. */
  setBranches(input: GitSetBranchesInput): Promise<void>
}

/**
 * Owns the git panel state and the active watch stream. A workspace switch
 * aborts the previous stream and opens a new one.
 *
 * Every method uses the captured {@link GitPanelModel} (which holds the
 * stable `ctx.remote.git` namespace) and the captured `ClientRemote` for
 * `$stream`; none access `this.ctx.remote` at runtime, avoiding the Cordis
 * traced-proxy fiber-walk on disposed namespace fibers.
 */
export class GitPanel extends Service implements IGitPanel {
  /** Active reconnecting stream; disposed on workspace switch or fiber teardown. */
  private stream: RemoteStream<GitStatusView> | undefined

  /**
   * @param ctx - Client root Context.
   * @param model - State model built from the captured `ctx.remote.git` namespace.
   * @param clientRemote - Captured `ctx.remote` for the `$stream` factory.
   */
  constructor(
    ctx: Context,
    private readonly model: GitPanelModel,
    private readonly clientRemote: ClientRemote,
  ) {
    super(ctx, 'gitPanel')
    ctx.effect(() => () => {
      this.disposeStream()
    }, 'git-panel.dispose')
  }

  read(): GitPanelSnapshot {
    return this.model.getSnapshot()
  }

  subscribe(listener: () => void): () => void {
    return this.model.subscribe(listener)
  }

  async follow(workspaceId: WorkspaceId): Promise<void> {
    // Already streaming this workspace: keep the live stream instead of
    // recycling it, so repeat effect runs and command pre-follows are no-ops.
    if (this.model.getSnapshot().workspaceId === workspaceId && this.stream !== undefined) return
    // Dispose the previous stream before opening the new one.
    this.disposeStream()
    this.model.setWorkspace(workspaceId)

    const stream = this.clientRemote.$stream<GitStatusView>({
      name: 'git status stream',
      open: signal => this.model.watch(workspaceId, signal),
      ended: accepted => accepted
        ? new RemoteStreamCarrierError('git status stream ended without a terminal result')
        : new Error('git status stream ended before its opening snapshot'),
    })
    this.stream = stream

    // Drive the stream asynchronously; do not block follow() on the first frame.
    this.driveStream(stream).catch((error: unknown) => {
      if (this.stream === stream) this.model.handleStreamFailure(error)
    })
  }

  async refresh(): Promise<void> {
    const workspaceId = this.model.getSnapshot().workspaceId
    if (workspaceId === undefined) return
    this.model.setLoading()
    await this.model.status(workspaceId)
  }

  async bind(input: GitBindInput): Promise<void> {
    const workspaceId = this.requireWorkspace('bind')
    this.model.setLoading()
    await this.model.bind(workspaceId, input)
  }

  async unbind(): Promise<void> {
    const workspaceId = this.requireWorkspace('unbind')
    this.model.setLoading()
    await this.model.unbind(workspaceId)
  }

  async setAutoCommit(autoCommit: boolean): Promise<void> {
    const workspaceId = this.requireWorkspace('setAutoCommit')
    this.model.setLoading()
    await this.model.setAutoCommit(workspaceId, autoCommit)
  }

  async setAutoPush(autoPush: boolean): Promise<void> {
    const workspaceId = this.requireWorkspace('setAutoPush')
    this.model.setLoading()
    await this.model.setAutoPush(workspaceId, autoPush)
  }

  async setSessionFullAccess(sessionFullAccess: boolean): Promise<void> {
    const workspaceId = this.requireWorkspace('setSessionFullAccess')
    this.model.setLoading()
    await this.model.setSessionFullAccess(workspaceId, sessionFullAccess)
  }

  async setRemote(remote: string): Promise<void> {
    const workspaceId = this.requireWorkspace('setRemote')
    this.model.setLoading()
    await this.model.setRemote(workspaceId, remote)
  }

  async commit(message: string): Promise<void> {
    const workspaceId = this.requireWorkspace('commit')
    this.model.setLoading()
    await this.model.commit(workspaceId, message)
  }

  async push(): Promise<void> {
    const workspaceId = this.requireWorkspace('push')
    this.model.setLoading()
    await this.model.push(workspaceId)
  }

  async promote(): Promise<void> {
    const workspaceId = this.requireWorkspace('promote')
    this.model.setLoading()
    await this.model.promote(workspaceId)
  }

  async checkoutBranch(branch: string): Promise<void> {
    const workspaceId = this.requireWorkspace('checkoutBranch')
    this.model.setLoading()
    await this.model.checkoutBranch(workspaceId, branch)
  }

  async setBranches(input: GitSetBranchesInput): Promise<void> {
    const workspaceId = this.requireWorkspace('setBranches')
    this.model.setLoading()
    await this.model.setBranches(workspaceId, input)
  }

  private requireWorkspace(operation: string): WorkspaceId {
    const workspaceId = this.model.getSnapshot().workspaceId
    if (workspaceId === undefined) {
      throw new Error(`git ${operation}: no workspace is being followed`)
    }
    return workspaceId
  }

  private disposeStream(): void {
    const stream = this.stream
    this.stream = undefined
    void stream?.dispose()
  }

  /** Iterate the reconnecting stream and install each frame into the model. */
  private async driveStream(stream: RemoteStream<GitStatusView>): Promise<void> {
    try {
      for await (const item of stream) {
        if (this.stream !== stream) return
        this.model.installView(item.value)
        item.accept()
      }
    } finally {
      // A stream that finished on its own no longer counts as live, so a later
      // follow() for the same workspace reopens instead of reusing a dead one.
      // A replaced stream must not clear its successor.
      if (this.stream === stream) this.stream = undefined
    }
  }
}
