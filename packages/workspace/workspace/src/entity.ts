/**
 * Package-private workspace entity: the single {@link Workspace}
 * implementation. Holds a record snapshot that is swapped in place after each
 * durable mutation; every write funnels through the private `mutate` so
 * `updatedAt` stamping and invalid-account pruning happen exactly once.
 * Not re-exported from the package entrypoint — consumers see only the
 * `Workspace` interface.
 * @module @deepseek-ai/dsh-workspace/src/entity
 */

import { stat } from 'node:fs/promises'
import type { SessionHeader, SessionId } from '@deepseek-ai/dsh-session'
import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import type { WorkspaceRecord } from './spec.ts'
import type { Workspace, WorkspaceGitBinding, WorkspaceId } from './types.ts'
import { realpathNormalize } from './paths.ts'

/** An insertSessionBefore request named a session or anchor not on the account (storage failures stay plain errors). */
export class WorkspaceMoveInvalidError extends Error {
  /**
   * @param message - Which id was unaccounted and where.
   */
  constructor(message: string) {
    super(message)
    this.name = 'WorkspaceMoveInvalidError'
  }
}

/**
 * A bindGit request carried an invalid remote URL: empty, contains whitespace
 * or control characters, or otherwise not a usable git remote.
 */
export class WorkspaceGitRemoteInvalidError extends Error {
  /**
   * @param remote - The rejected remote value.
   */
  constructor(readonly remote: string) {
    super(`invalid git remote '${remote}': must be non-empty with no whitespace or control characters`)
    this.name = 'WorkspaceGitRemoteInvalidError'
  }
}

/**
 * A bindGit request carried an invalid branch name: contains forbidden git-ref
 * characters (`..`, leading `-`, spaces, `~^:?*[\\`) or is empty.
 */
export class WorkspaceGitBranchInvalidError extends Error {
  /**
   * @param branch - The rejected branch value.
   */
  constructor(readonly branch: string) {
    super(`invalid git branch '${branch}': must be a valid git ref without forbidden characters`)
    this.name = 'WorkspaceGitBranchInvalidError'
  }
}

/** A git policy update targeted a workspace without a git binding. */
export class WorkspaceGitUnboundError extends Error {
  constructor() {
    super('cannot change a git policy on an unbound workspace; bind a git remote first')
    this.name = 'WorkspaceGitUnboundError'
  }
}

/**
 * The registry-owned machinery an entity mutates through. Entities never see
 * the registry itself — only the open table, the canonical session-path
 * index backing the `sessionIds` projection, its header index, and
 * attach-time header reads.
 */
export interface WorkspaceEntityHost {
  /**
   * Resolve the open `workspaces` table.
   * @returns the table; throws while the registry has not started yet.
   */
  table(): KvTable<WorkspaceId, WorkspaceRecord>

  /**
   * Validate an already-accounted session, preserving ownership when its fully
   * qualified cwd cannot resolve because a path component is missing.
   * @param id - Session already present in this workspace's candidate account.
   * @param path - Workspace's stored canonical directory.
   * @returns whether the candidate remains a member.
   */
  candidateMatches(id: SessionId, path: string): boolean

  /**
   * Read one stored session header for attach validation.
   * @param id - The session whose header to read.
   * @returns the header; rejects when session persistence is absent or holds
   * no session with this id.
   */
  readSessionHeader(id: SessionId): Promise<SessionHeader>

  /**
   * Read the indexed header of a session that {@link candidateMatches} accepted.
   * @param id - Session currently returned by `sessionIds`.
   * @returns the immutable indexed header.
   */
  sessionHeader(id: SessionId): SessionHeader

  /**
   * Publish a successfully validated canonical cwd to the projection index.
   * @param id - Validated session id.
   * @param path - Canonical existing directory from the immutable header cwd.
   */
  rememberSessionPath(id: SessionId, path: string): void
}

/** Chain-slot abort sentinel thrown by the update fn when the record needs no change; only `mutate` observes it. */
const unchangedSentinel = new Error('workspace record unchanged (internal sentinel)')

/** The single {@link Workspace} implementation; constructed only by the registry. */
export class WorkspaceEntity implements Workspace {
  private record: WorkspaceRecord

  /**
   * @param host - Registry-owned table, session-path index, and header reads.
   * @param id - The record's stable id.
   * @param record - The validated record snapshot loaded or just written.
   */
  constructor(
    private readonly host: WorkspaceEntityHost,
    readonly id: WorkspaceId,
    record: WorkspaceRecord,
  ) {
    this.record = record
  }

  get path(): string {
    return this.record.path
  }

  get title(): string {
    return this.record.title
  }

  get createdAt(): string {
    return this.record.createdAt
  }

  get updatedAt(): string {
    return this.record.updatedAt
  }

  get sessionIds(): readonly SessionId[] {
    return this.record.sessionIds.filter(id => this.host.candidateMatches(id, this.record.path))
  }

  /** Reads the registry's startup and attach-time header index without persistence I/O. */
  getSessionHeaders(): readonly SessionHeader[] {
    return this.sessionIds.map(id => this.host.sessionHeader(id))
  }

  async setTitle(title: string): Promise<void> {
    await this.mutate(record => ({ ...record, title }))
  }

  async attachSession(sessionId: SessionId, options?: { readonly independentCwd?: boolean }): Promise<void> {
    // Validation is skipped when the settled snapshot already accounts the
    // id: the cwd fact was checked when it first attached and both inputs
    // (stored header cwd, workspace path) are immutable. Membership itself is
    // decided on the write chain inside `mutate`, never on this snapshot.
    if (!this.record.sessionIds.includes(sessionId)) {
      if (options?.independentCwd === true) {
        // A dedicated zone owns its own project directory: the Session is
        // listed under this Workspace for grouping only, so account it under
        // the Workspace path without the cwd-equality fact.
        this.host.rememberSessionPath(sessionId, this.record.path)
      } else {
        const header = await this.host.readSessionHeader(sessionId)
        if (header.cwd === undefined) {
          throw new Error(
            `cannot attach session '${sessionId}' to workspace '${this.record.path}': `
            + 'its stored header carries no cwd to validate against',
          )
        }
        let cwd: string
        try {
          cwd = await realpathNormalize(header.cwd)
        } catch (error) {
          throw new Error(
            `cannot attach session '${sessionId}' to workspace '${this.record.path}': `
            + `its cwd '${header.cwd}' does not resolve, so it cannot be validated`,
            { cause: error },
          )
        }
        if (!(await stat(cwd)).isDirectory()) {
          throw new Error(
            `cannot attach session '${sessionId}' to workspace '${this.record.path}': `
            + `its cwd '${header.cwd}' is not a directory`,
          )
        }
        if (cwd !== this.record.path) {
          throw new Error(
            `cannot attach session '${sessionId}' to workspace '${this.record.path}': `
            + `its cwd resolves to '${cwd}'`,
          )
        }
        this.host.rememberSessionPath(sessionId, cwd)
      }
    }
    await this.mutate(record => record.sessionIds.includes(sessionId)
      ? record
      : { ...record, sessionIds: [sessionId, ...record.sessionIds] })
  }

  async insertSessionBefore(sessionId: SessionId, beforeSessionId?: SessionId): Promise<void> {
    await this.mutate((record) => {
      if (!record.sessionIds.includes(sessionId)) {
        throw new WorkspaceMoveInvalidError(
          `cannot move session '${sessionId}' in workspace '${record.path}': the session is not accounted`,
        )
      }
      if (beforeSessionId !== undefined && !record.sessionIds.includes(beforeSessionId)) {
        throw new WorkspaceMoveInvalidError(
          `cannot move session '${sessionId}' before '${beforeSessionId}' in workspace '${record.path}': `
          + 'the anchor session is not accounted',
        )
      }
      if (beforeSessionId === sessionId) return record
      const without = record.sessionIds.filter(id => id !== sessionId)
      const at = beforeSessionId === undefined ? without.length : without.indexOf(beforeSessionId)
      const sessionIds = [...without.slice(0, at), sessionId, ...without.slice(at)]
      return sessionIds.every((id, index) => id === record.sessionIds[index])
        ? record
        : { ...record, sessionIds }
    })
  }

  async detachSession(sessionId: SessionId): Promise<void> {
    await this.mutate(record => record.sessionIds.includes(sessionId)
      ? { ...record, sessionIds: record.sessionIds.filter(id => id !== sessionId) }
      : record)
  }

  async status(): Promise<'ok' | 'missing-dir'> {
    try {
      return (await stat(this.record.path)).isDirectory() ? 'ok' : 'missing-dir'
    } catch {
      // Any stat failure (ENOENT, dangling parent, permission loss) means the
      // directory is not usable right now; the record itself never mutates.
      return 'missing-dir'
    }
  }

  get git(): WorkspaceGitBinding | undefined {
    return this.record.git
  }

  async bindGit(binding: Omit<WorkspaceGitBinding, 'boundAt'>): Promise<WorkspaceGitBinding> {
    validateGitRemote(binding.remote)
    validateGitBranches(binding.branches, binding.activeBranch)
    const boundAt = new Date().toISOString()
    const stored: WorkspaceGitBinding = { ...binding, branches: [...binding.branches], boundAt }
    await this.mutate(record => ({ ...record, git: stored }))
    return stored
  }

  /**
   * Replace the promotion chain. The active branch is kept when it remains a
   * member of the new chain, otherwise it falls back to the first entry.
   * @param branches - ordered promotion chain.
   * @param activeBranch - explicit active branch, or the kept/fallback entry.
   */
  async setGitBranches(branches: readonly string[], activeBranch?: string): Promise<void> {
    if (this.record.git === undefined) throw new WorkspaceGitUnboundError()
    const fallback = branches[0]
    if (fallback === undefined) throw new WorkspaceGitBranchInvalidError(activeBranch ?? '')
    const current = this.record.git.activeBranch
    const next = activeBranch ?? (branches.includes(current) ? current : fallback)
    validateGitBranches(branches, next)
    await this.mutate(record => ({
      ...record,
      git: {
        ...(record.git as WorkspaceGitBinding),
        branches: [...branches],
        activeBranch: next,
      },
    }))
  }

  /**
   * Switch the active branch to another member of the chain.
   * @param branch - a branch already on the chain.
   */
  async setActiveBranch(branch: string): Promise<void> {
    if (this.record.git === undefined) throw new WorkspaceGitUnboundError()
    validateGitBranch(branch)
    if (!this.record.git.branches.includes(branch)) throw new WorkspaceGitBranchInvalidError(branch)
    await this.mutate(record => ({
      ...record,
      git: { ...(record.git as WorkspaceGitBinding), activeBranch: branch },
    }))
  }

  async unbindGit(): Promise<void> {
    if (this.record.git === undefined) return
    await this.mutate((record) => {
      const { git: _removed, ...rest } = record
      return rest as WorkspaceRecord
    })
  }

  async setGitAutoCommit(autoCommit: boolean): Promise<void> {
    if (this.record.git === undefined) throw new WorkspaceGitUnboundError()
    await this.mutate(record => ({
      ...record,
      git: { ...(record.git as WorkspaceGitBinding), autoCommit },
    }))
  }

  /**
   * Update only the auto-push policy of an existing binding.
   * @param autoPush - New auto-push policy.
   */
  async setGitAutoPush(autoPush: boolean): Promise<void> {
    if (this.record.git === undefined) throw new WorkspaceGitUnboundError()
    await this.mutate(record => ({
      ...record,
      git: { ...(record.git as WorkspaceGitBinding), autoPush },
    }))
  }

  /**
   * Update only the session full-access policy of an existing binding.
   * @param sessionFullAccess - New session full-access policy.
   */
  async setGitSessionFullAccess(sessionFullAccess: boolean): Promise<void> {
    if (this.record.git === undefined) throw new WorkspaceGitUnboundError()
    await this.mutate(record => ({
      ...record,
      git: { ...(record.git as WorkspaceGitBinding), sessionFullAccess },
    }))
  }

  /**
   * Update only the remote URL of an existing binding.
   * @param remote - New remote URL.
   */
  async setGitRemote(remote: string): Promise<void> {
    if (this.record.git === undefined) throw new WorkspaceGitUnboundError()
    validateGitRemote(remote)
    await this.mutate(record => ({
      ...record,
      git: { ...(record.git as WorkspaceGitBinding), remote },
    }))
  }

  /**
   * The single write path: run `fn` on the domain write chain via
   * `table.update`, stamping `updatedAt` and pruning candidates that no
   * longer pass the candidate membership check, then swap the
   * snapshot.
   *
   * `fn` sees the value current at its chain slot, so membership decisions
   * (attach/detach idempotence) are race-free against queued writes; a fn
   * signalling no change by returning `current` verbatim aborts the slot
   * through the sentinel when pruning also finds nothing, so a no-op neither
   * rewrites the medium nor emits a change event.
   */
  private async mutate(fn: (record: WorkspaceRecord) => WorkspaceRecord): Promise<void> {
    let next: WorkspaceRecord
    try {
      next = await this.host.table().update(this.id, (current) => {
        const changed = fn(current)
        const sessionIds = changed.sessionIds.filter(
          id => this.host.candidateMatches(id, changed.path),
        )
        if (changed === current && sessionIds.length === current.sessionIds.length) {
          throw unchangedSentinel
        }
        return { ...changed, sessionIds, updatedAt: new Date().toISOString() }
      })
    } catch (error) {
      if (error === unchangedSentinel) return
      throw error
    }
    this.record = next
  }
}

/** Reject a remote with whitespace, control characters, or empty. */
function validateGitRemote(remote: string): void {
  if (remote.length === 0 || /\s/.test(remote) || /[\x00-\x1f\x7f]/.test(remote)) {
    throw new WorkspaceGitRemoteInvalidError(remote)
  }
}

/** Reject a branch with forbidden git-ref characters or empty. */
function validateGitBranch(branch: string): void {
  if (branch.length === 0) {
    throw new WorkspaceGitBranchInvalidError(branch)
  }
  // Forbidden in git refs: .., leading -, spaces, ~^:?*[\ and ASCII control characters.
  if (branch.includes('..') || branch.startsWith('-') || /[\s~^:?*[\\\x00-\x1f\x7f]/.test(branch)) {
    throw new WorkspaceGitBranchInvalidError(branch)
  }
}

/** Reject an empty, duplicated, or non-member active branch chain. */
function validateGitBranches(branches: readonly string[], activeBranch: string): void {
  if (branches.length === 0) {
    throw new WorkspaceGitBranchInvalidError(activeBranch)
  }
  for (const branch of branches) validateGitBranch(branch)
  if (new Set(branches).size !== branches.length) {
    throw new WorkspaceGitBranchInvalidError(activeBranch)
  }
  if (!branches.includes(activeBranch)) {
    throw new WorkspaceGitBranchInvalidError(activeBranch)
  }
}
