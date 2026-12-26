/**
 * Browser-safe git status, binding, and change vocabulary for the
 * `git` Remote namespace. Types only — generated Remote clients consume
 * this module without Host runtime code.
 * @module @deepseek-ai/dsh-api-git-controller/types
 */

import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'

// Import the protocol module so the declaration at the end of this file
// augments its error map rather than defining an unrelated ambient module.
import type {} from '@deepseek-ai/dsh-typert-protocol'

/** A file state as reported by git status. */
export type GitFileState = 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'conflicted'

/** One changed path in the working tree or index, projected for the browser. */
export interface GitFileView {
  /** Repository-relative path with POSIX separators. */
  readonly path: string
  /** The change type git reports. */
  readonly state: GitFileState
  /** True when the change is in the index (staged). */
  readonly staged: boolean
  /** Original path for renames; absent for other states. */
  readonly originalPath?: string
}

/** One commit as returned by git log, projected for the browser. */
export interface GitCommitView {
  /** Full commit object id. */
  readonly oid: string
  /** Abbreviated commit id. */
  readonly shortOid: string
  /** The commit message subject line. */
  readonly message: string
  /** Commit author name. */
  readonly author: string
  /** ISO-8601 commit timestamp. */
  readonly timestamp: string
}

/** The durable git binding recorded on a workspace, projected for the browser. */
export interface GitBindingView {
  /** Remote URL recorded for this workspace. */
  readonly remote: string
  /** Ordered promotion chain of user-defined branch names. */
  readonly branches: readonly string[]
  /** Currently checked-out branch; a member of `branches`. */
  readonly activeBranch: string
  /** When true, the git consumer commits after each agent turn that changed files. */
  readonly autoCommit: boolean
  /** When true, harness-created commits and promotions publish the branch. */
  readonly autoPush: boolean
  /** When true, a Session created in the bound workspace starts on the full-access preset. */
  readonly sessionFullAccess: boolean
  /** ISO-8601 instant the binding was recorded. */
  readonly boundAt: string
}

/** The git repository enclosing a workspace directory, projected for the browser. */
export interface GitRepositoryView {
  /** Absolute repository top-level directory. */
  readonly root: string
  /** Current branch name, or 'HEAD' when detached. */
  readonly branch: string
  /** Origin remote URL, when configured. */
  readonly remote?: string
}

/** Complete renderable state of one workspace's git panel. */
export interface GitStatusView {
  /** Whether the workspace has a recorded git binding. */
  readonly bound: boolean
  /** The enclosing repository, present when the directory is inside one. */
  readonly repository?: GitRepositoryView
  /** The recorded binding, present when the workspace is bound. */
  readonly binding?: GitBindingView
  /** True when the working tree and index have no changes. */
  readonly clean: boolean
  /** Commits the local branch is ahead of its upstream. */
  readonly ahead: number
  /** Commits the local branch is behind its upstream. */
  readonly behind: number
  /** Every change the working tree and index hold. */
  readonly changes: readonly GitFileView[]
  /** Recent commits, newest first. */
  readonly commits: readonly GitCommitView[]
}

/** A request to bind a workspace to a remote git repository. */
export interface GitBindInput {
  /** Remote origin URL. */
  readonly remote: string
  /** Entry branch; used when `branches` is absent. */
  readonly branch: string
  /** Ordered promotion chain; defaults to `[branch]`. */
  readonly branches?: readonly string[]
  /** Whether to auto-commit after each agent turn. */
  readonly autoCommit: boolean
  /** Whether harness-created commits and promotions push the branch; default false. */
  readonly autoPush?: boolean
  /**
   * Whether a Session created in the workspace starts on the full-access
   * preset; default true.
   */
  readonly sessionFullAccess?: boolean
}

/** A request to replace a binding's promotion chain. */
export interface GitSetBranchesInput {
  /** Ordered promotion chain. */
  readonly branches: readonly string[]
  /** Active branch to keep; the entity falls back when it leaves the chain. */
  readonly activeBranch: string
}

/**
 * One Workspace addressed by a git verb. The `workspaceId` field is the
 * `workspace` resource identity the Gateway resolves for access control, so
 * every git request carries it as a top-level field.
 */
export interface GitWorkspaceRequest {
  /** Target workspace identity. */
  readonly workspaceId: WorkspaceId
}

/** A request to bind a workspace to a remote git repository. */
export interface GitBindRequest extends GitBindInput {
  /** Target workspace identity. */
  readonly workspaceId: WorkspaceId
}

/** A request to update a binding's auto-commit policy. */
export interface GitAutoCommitRequest extends GitWorkspaceRequest {
  /** Whether the git consumer commits after each agent turn. */
  readonly autoCommit: boolean
}

/** A request to update a binding's auto-push policy. */
export interface GitAutoPushRequest extends GitWorkspaceRequest {
  /** Whether harness-created commits and promotions publish the branch. */
  readonly autoPush: boolean
}

/** A request to update a binding's session full-access policy. */
export interface GitSessionFullAccessRequest extends GitWorkspaceRequest {
  /** Whether a Session created in the workspace starts on the full-access preset. */
  readonly sessionFullAccess: boolean
}

/** A request to update a binding's remote URL. */
export interface GitSetRemoteRequest extends GitWorkspaceRequest {
  /** New origin URL recorded on the binding and the repository. */
  readonly remote: string
}

/** A request to commit one workspace's working tree. */
export interface GitCommitRequest extends GitWorkspaceRequest {
  /** Commit message. */
  readonly message: string
}

/** A request to check out one branch of a binding's promotion chain. */
export interface GitCheckoutBranchRequest extends GitWorkspaceRequest {
  /** A branch on the chain. */
  readonly branch: string
}

/** A request to replace a binding's promotion chain. */
export interface GitSetBranchesRequest extends GitSetBranchesInput {
  /** Target workspace identity. */
  readonly workspaceId: WorkspaceId
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** The git executable could not be resolved. */
    'git/unavailable': {}
    /** The requested remote URL is invalid. */
    'git/invalid-remote': {}
    /** The directory is not inside a git repository. */
    'git/not-a-repository': {}
    /** A git command exited with a non-zero code. */
    'git/command-failed': { readonly command: string; readonly exitCode: number | null }
    /** The working tree had no changes to commit. */
    'git/nothing-to-commit': {}
    /** The requested branch is invalid or outside the promotion chain. */
    'git/invalid-branch': { readonly branch: string }
    /** A promotion merge conflicted; the working tree was restored. */
    'git/promotion-conflict': {}
    /** The active branch is the last entry of the promotion chain. */
    'git/no-promotion-target': {}
    /** The workspace has no recorded git binding. */
    'git/not-bound': {}
    /** No registration carries that Workspace identity. */
    'git/workspace-unknown': { readonly workspaceId: WorkspaceId }
  }
}
