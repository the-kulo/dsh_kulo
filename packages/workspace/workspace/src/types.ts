/**
 * Public type vocabulary of the workspace entity: the `WorkspaceId` brand and
 * the `Workspace` consumer interface. Types only — the `WorkspaceId` factory
 * lives in `index.ts` (this file carries no runtime code).
 * @module @deepseek-ai/dsh-workspace/src/types
 */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type { SessionHeader, SessionId } from '@deepseek-ai/dsh-session/types'
import type { TypertResource } from '@deepseek-ai/dsh-typert-protocol'

/**
 * Identifies one workspace record. A generated uuid, never the path: path
 * normalization rewrites paths, and a reference anchor must stay stable.
 */
export type WorkspaceId = Branded<'WorkspaceId'>

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertResourceMap {
    /** One Workspace; the Workspace Controller registers its default `workspaceId` wire field. */
    workspace: TypertResource<WorkspaceId>
  }

  interface RemoteErrorDetailsMap {
    /** No registration carries that Workspace identity. */
    'workspace/not-found': { readonly workspaceId: WorkspaceId }
  }
}

/**
 * The durable git binding recorded on a workspace: remote URL, an ordered
 * promotion chain, the active branch, and the commit/push policies. Stored as
 * an optional field on the workspace record; absent means the workspace is not
 * bound to a repository.
 */
export interface WorkspaceGitBinding {
  /** Remote URL recorded for this workspace, e.g. `git@github.com:org/repo.git`. */
  readonly remote: string
  /**
   * Ordered promotion chain of user-defined branch names. The first entry is
   * the entry branch; `promote` merges the active branch into the next entry.
   */
  readonly branches: readonly string[]
  /** Currently checked-out branch; always a member of {@link branches}. */
  readonly activeBranch: string
  /** When true, the git consumer commits after each agent turn that changed files. */
  readonly autoCommit: boolean
  /**
   * When true, every commit the harness creates and every promotion also
   * publishes the affected branch to the bound remote.
   */
  readonly autoPush: boolean
  /**
   * When true, a Session created in this workspace starts on the full-access
   * preset (`danger-full-access` sandbox with no approval prompts) instead of
   * the configured default. Bindings written before the field existed read as
   * `true`.
   */
  readonly sessionFullAccess: boolean
  /** ISO-8601 instant the binding was recorded. */
  readonly boundAt: string
}

/**
 * Activity families a `workspace/session-activity` listener may report. This
 * package declares none: each provider merges its own key from a module both
 * its Host and Client faces import, so a consumer that renders the families
 * sees exactly the keys its program compiled and falls through to a generic
 * description for any other. The shipped providers merge `turn` (the Agent
 * registry), `job` (the job registry seam), `subagent` (the Subagent
 * runtime), and `schedule` (the Schedule plugin).
 */
export interface SessionActivityKindMap {}

/** One activity family key. */
export type SessionActivityKind = keyof SessionActivityKindMap

/** One active item of a family that has per-item identity. */
export interface SessionActivityItem {
  /** Family-specific identity: a session id, a job id, or a schedule id. */
  readonly id: string
  /** Display label when the family carries one (a job label, a subagent label). */
  readonly label?: string
}

/**
 * One reason a session counts as active for archive admission. Families with
 * per-item identity list their items so a caller can name what must stop.
 */
export interface SessionActivity {
  readonly kind: SessionActivityKind
  /** Active items of the family; absent for a family without per-item identity (`turn`). */
  readonly items?: readonly SessionActivityItem[]
}

/**
 * One workspace: a stable id over an existing directory, a display title, and
 * an ordered candidate account of sessions. Membership validates header cwd
 * against the workspace path, but preserves an existing account when its
 * fully qualified cwd is missing. Consumers only see this interface; the
 * implementation stays private.
 */
export interface Workspace {
  /** Stable record id (generated uuid). */
  readonly id: WorkspaceId

  /**
   * Canonical directory path: the `fs.realpath` of the path given at create
   * time (trailing slashes, `..`, and symlinks all resolved). Never rewritten
   * afterwards, even when the directory disappears (see {@link status}).
   */
  readonly path: string

  /** Display title. Defaults to the final path segment, or a filesystem root's own spelling; duplicates are allowed. */
  readonly title: string

  /** ISO-8601 creation instant, stamped at create and never rewritten. */
  readonly createdAt: string

  /** ISO-8601 instant of the last durable mutation (create counts as one). */
  readonly updatedAt: string

  /**
   * Header-validated sessions in manually owned order: a new session is
   * prepended at attach, explicit reordering goes through
   * `insertSessionBefore`, and activity never reorders. The durable candidate
   * account is filtered synchronously: missing headers, invalid cwd values,
   * and canonical cwd mismatches are never returned. A fully qualified cwd
   * whose realpath or directory stat fails with ENOENT preserves an existing
   * candidate, including a dangling symlink; other filesystem failures do not.
   * A subsequent mutation prunes filtered candidates, not missing-directory
   * candidates. This does not admit new sessions or recreate directories.
   */
  readonly sessionIds: readonly SessionId[]

  /**
   * List the stored headers of the current members.
   * @returns a new array with one header per entry of {@link sessionIds}, in the same order.
   */
  getSessionHeaders(): readonly SessionHeader[]

  /** Durable git binding, or undefined when this workspace is not bound to a repository. */
  readonly git: WorkspaceGitBinding | undefined

  /**
   * Record or replace the git binding; returns the stored binding.
   * @param binding - Remote URL, promotion chain, active branch, and the
   * commit/push policies. `boundAt` is stamped by the method.
   * @returns the stored binding with the stamped timestamp.
   */
  bindGit(binding: Omit<WorkspaceGitBinding, 'boundAt'>): Promise<WorkspaceGitBinding>

  /** Remove the git binding; idempotent. */
  unbindGit(): Promise<void>

  /**
   * Update only the auto-commit policy of an existing binding; rejects when
   * the workspace is unbound.
   * @param autoCommit - New auto-commit policy.
   */
  setGitAutoCommit(autoCommit: boolean): Promise<void>

  /**
   * Update only the auto-push policy of an existing binding; rejects when the
   * workspace is unbound.
   * @param autoPush - New auto-push policy.
   */
  setGitAutoPush(autoPush: boolean): Promise<void>

  /**
   * Update only the session full-access policy of an existing binding; rejects
   * when the workspace is unbound.
   * @param sessionFullAccess - New session full-access policy.
   */
  setGitSessionFullAccess(sessionFullAccess: boolean): Promise<void>

  /**
   * Update only the remote URL of an existing binding; rejects when the
   * workspace is unbound. The promotion chain, the active branch, the
   * commit/push policies, and `boundAt` stay untouched — unlike `bindGit`,
   * no repository command runs and no branch is checked out.
   * @param remote - New remote URL.
   */
  setGitRemote(remote: string): Promise<void>

  /**
   * Replace the promotion chain; rejects when the workspace is unbound. The
   * active branch is kept when it remains on the chain, else the first entry.
   * @param branches - ordered promotion chain.
   * @param activeBranch - explicit active branch, or the kept/fallback entry.
   */
  setGitBranches(branches: readonly string[], activeBranch?: string): Promise<void>

  /**
   * Switch the active branch to another member of the chain; rejects when the
   * workspace is unbound or the branch is not on the chain.
   * @param branch - a branch already on the chain.
   */
  setActiveBranch(branch: string): Promise<void>

  /**
   * Replace the display title durably.
   * @param title - New title; any string, duplicates across workspaces allowed.
   * @returns resolution after durability.
   */
  setTitle(title: string): Promise<void>

  /**
   * Prepend a session to this workspace's candidate account. An already
   * accounted id resolves without writing, aside from the durable
   * filtered-candidate prune every accepted mutation performs. A new id's
   * live or persisted
   * header cwd must resolve to an existing directory equal to {@link path};
   * unknown ids, missing or invalid cwd values, and mismatches reject without
   * writing. `independentCwd` skips the cwd validation for a dedicated-zone
   * Session that owns its own project directory and is listed here only for
   * grouping.
   * @param sessionId - The session to record.
   * @param options - `independentCwd` accounts the Session under this
   *   Workspace path without requiring its cwd to equal it.
   * @returns resolution after durability.
   */
  attachSession(sessionId: SessionId, options?: { readonly independentCwd?: boolean }): Promise<void>

  /**
   * Move an accounted session within the manual order, DOM-insertBefore-like:
   * with an anchor the session lands before it, without one it appends to the
   * end. Only the moved id changes position. A session or anchor absent from
   * the account rejects without writing; a move to the current position
   * resolves without writing, aside from the durable filtered-candidate
   * prune every accepted mutation performs; decided on the domain write
   * chain.
   * @param sessionId - The accounted session to move.
   * @param beforeSessionId - Accounted anchor to insert before; omitted appends.
   * @returns resolution after durability.
   */
  insertSessionBefore(sessionId: SessionId, beforeSessionId?: SessionId): Promise<void>

  /**
   * Remove a session from this workspace's account. Idempotent: an id not on
   * the account resolves without writing, aside from the durable
   * filtered-candidate prune every accepted mutation performs; decided on
   * the domain write chain like attach. Never touches the session's own stored log.
   * @param sessionId - The session to remove.
   * @returns resolution after durability.
   */
  detachSession(sessionId: SessionId): Promise<void>

  /**
   * Live directory check, uncached: whether {@link path} currently exists and
   * is a directory. A missing directory never mutates the record — the
   * directory may only be temporarily moved.
   * @returns `'ok'` when the directory exists, `'missing-dir'` otherwise.
   */
  status(): Promise<'ok' | 'missing-dir'>
}
