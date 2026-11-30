/**
 * Auto-commit consumer: listens for turn-end events and creates git commits
 * when the active workspace has a git binding with autoCommit enabled, then
 * publishes the branch when that binding also enables autoPush.
 *
 * With `message: 'ai'` the turn's changes are first handed to one planning call
 * that groups them into functional-module commits; the model's subject becomes
 * the commit message and the session id is appended as the body. An unavailable
 * planner falls back to the fixed turn template.
 * @module @deepseek-ai/dsh-git
 */

import { realpath } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { Workspace, WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import type { WorkspaceGitBinding } from '@deepseek-ai/dsh-workspace/types'
import type { CommitPlanConfig, PlanRoute } from './commit-plan.ts'
import { planCommits } from './commit-plan.ts'

/** Configuration for the auto-commit consumer. */
export interface AutoCommitConfig {
  /** Whether auto-commit is enabled. Default true. */
  enabled: boolean
  /** Debounce window in milliseconds. Default 2000. */
  debounceMs: number
  /** Author name for generated commits. Default 'DeepSeek Harness'. */
  authorName: string
  /** Author email for generated commits. Default 'dsh@localhost'. */
  authorEmail: string
  /**
   * Message authoring. `'ai'` plans grouped commits per turn through the
   * session route; `'template'` keeps the fixed `dsh: turn N — …` subject.
   * Default `'ai'`.
   */
  message?: 'ai' | 'template'
  /** Route attempts for AI planning, including the session route. Default 3. */
  planAttempts?: number
  /** Per-attempt AI planning timeout in milliseconds. Default 30000. */
  planTimeoutMs?: number
}

/** Resolved planner bounds plus the message mode the plugin chose. */
interface PlanOptions extends CommitPlanConfig {
  readonly mode: 'ai' | 'template'
}

/**
 * Install the auto-commit consumer. Observes `session/event` for `turn/end`
 * and creates commits when the active workspace has a binding with
 * `autoCommit: true`; a binding that also sets `autoPush: true` has the branch
 * published right after the commits.
 *
 * Failures are logged and never break the agent turn.
 *
 * @param ctx - Cordis context with `git` and session events.
 * @param workspaceRegistry - The workspace registry for listing workspaces.
 * @param config - Auto-commit configuration.
 * @returns a cleanup function that clears pending debounce timers.
 */
export function installAutoCommit(
  ctx: Context,
  workspaceRegistry: WorkspaceRegistry,
  config: AutoCommitConfig,
): () => void {
  if (!config.enabled) return () => {}

  const plan: PlanOptions = {
    mode: config.message ?? 'ai',
    attempts: config.planAttempts ?? 3,
    timeoutMs: config.planTimeoutMs ?? 30_000,
  }
  const pending = new Map<string, ReturnType<typeof setTimeout>>()

  const scheduleCommit = (workspace: Workspace, session: Session, turn: number) => {
    const existing = pending.get(workspace.path)
    if (existing !== undefined) clearTimeout(existing)

    const timer = setTimeout(() => {
      pending.delete(workspace.path)
      void commitTurn(ctx, workspace, session, turn, plan)
    }, config.debounceMs)

    pending.set(workspace.path, timer)
  }

  const off = ctx.on('session/event', (_session: Session, event: SessionEvent) => {
    if (event.type !== 'turn/end') return

    void (async () => {
      try {
        const workspaces = workspaceRegistry.list()
        const cwd = _session.header.cwd
        if (!cwd) return

        let canonicalCwd: string | undefined
        try {
          canonicalCwd = await realpath(cwd)
        } catch (_err: unknown) {
          // Non-existent or otherwise unresolvable cwd — not repo-threatening.
          return
        }

        // Find the workspace matching the session cwd.
        const workspace: Workspace | undefined = workspaces.find(ws => ws.path === canonicalCwd)
        if (!workspace) return

        const binding: WorkspaceGitBinding | undefined = workspace.git
        if (!binding || !binding.autoCommit) return

        scheduleCommit(workspace, _session, event.data.turn)
      } catch (_error: unknown) {
        // Session cwd canonicalization or workspace listing failed — not repo-threatening.
      }
    })()
  })

  return () => {
    off()
    for (const timer of pending.values()) clearTimeout(timer)
    pending.clear()
  }
}

/**
 * Commit one finished turn, then publish the branch when the binding asks for
 * it.
 * @param ctx - Cordis context.
 * @param workspace - The bound workspace whose turn ended.
 * @param session - The session that produced the turn.
 * @param turn - The turn number for the template fallback message.
 * @param plan - Resolved message mode and planner bounds.
 */
async function commitTurn(
  ctx: Context,
  workspace: Workspace,
  session: Session,
  turn: number,
  plan: PlanOptions,
): Promise<void> {
  const directory = workspace.path
  try {
    const status = await ctx.git.status(directory)
    if (status === undefined || status.clean) return

    const committed = await commitTurnChanges(ctx, directory, session, turn, status.changes, plan)
    if (!committed) return

    const binding = workspace.git
    if (binding === undefined || !binding.autoPush) return
    // Publish the branch the commits actually landed on; a manual checkout made
    // outside the harness leaves the recorded active branch stale.
    const branch = status.repository.branch
    if (branch === 'HEAD') return
    try {
      await ctx.git.push({ directory, branch })
    } catch (error: unknown) {
      // A rejected push keeps the local commits; the panel's ahead count still
      // shows what is unpublished, so the failure is reported without failing
      // the turn.
      ctx.logger.warn(`git auto-push failed for ${directory}: ${String(error)}`)
    }
  } catch (error: unknown) {
    ctx.logger.warn(`git auto-commit failed for ${directory}: ${String(error)}`)
  }
}

/**
 * Turn one status snapshot into commits: an AI plan when available, otherwise
 * the fixed template.
 * @param ctx - Cordis context.
 * @param directory - The absolute workspace path.
 * @param session - The session that produced the turn.
 * @param turn - The turn number for the template message.
 * @param changes - The working-tree changes to commit.
 * @param plan - Resolved message mode and planner bounds.
 * @returns whether at least one commit was created.
 */
async function commitTurnChanges(
  ctx: Context,
  directory: string,
  session: Session,
  turn: number,
  changes: readonly { readonly path: string; readonly state: string }[],
  plan: PlanOptions,
): Promise<boolean> {
  const template = () => `dsh: turn ${turn} — ${changes.length} file(s) changed`

  if (plan.mode === 'ai') {
    const planned = await planCommits(ctx, {
      changes,
      sessionId: session.id,
      recentSubjects: await recentSubjects(ctx, directory),
    }, plan, sessionRoute(session))
    if (planned !== undefined) {
      const claimed = new Set<string>()
      for (const group of planned) {
        await ctx.git.commit({
          directory,
          message: `${group.message}\n\nSession: ${session.id}`,
          paths: group.paths,
        })
        for (const path of group.paths) claimed.add(path)
      }
      const leftover = changes.map(change => change.path).filter(path => !claimed.has(path))
      if (leftover.length > 0) {
        await ctx.git.commit({
          directory,
          message: `dsh: turn ${turn} — ${leftover.length} file(s) not covered by the AI plan`,
          paths: leftover,
        })
      }
      return true
    }
    ctx.logger.warn(`git auto-commit: no usable AI plan for ${directory}; using the turn template`)
  }

  const result = await ctx.git.commit({ directory, message: template() })
  return result.committed
}

/**
 * Read the route the session ran on; the planner tries it first.
 * @param session - The session that produced the turn.
 * @returns the provider/model pair, or undefined when the header carries none.
 */
function sessionRoute(session: Session): PlanRoute | undefined {
  const config = session.requestHeader()?.config
  if (config === undefined) return undefined
  return { provider: config.provider, model: config.model }
}

/**
 * Read recent commit subjects for style matching; planning survives their absence.
 * @param ctx - Cordis context.
 * @param directory - The absolute workspace path.
 * @returns the newest subjects, truncated to one line each.
 */
async function recentSubjects(ctx: Context, directory: string): Promise<readonly string[]> {
  try {
    const log = await ctx.git.log(directory, 10)
    return log
      .map(commit => (commit.message.split('\n')[0] ?? '').trim())
      .filter(subject => subject !== '')
  } catch {
    return []
  }
}
