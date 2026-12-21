/**
 * Agent-team history view tab: the Lead Session's durable `agentTeam` task
 * board beside the current subagent roster, rendered one tab beside Chat and
 * Trajectory. The view is read-only history; with no team record it shows one
 * localized empty state.
 */
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TeamTaskView } from '@deepseek-ai/dsh-agent-team/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { NS, type TeamKey } from './locales.ts'
import css from './TeamHistoryView.module.css'

/** Full props of the Agent-team history view tab. */
export type TeamHistoryViewProps = PropsRuntime<'conversation.view'> & PropsLocale<typeof NS>

type VisibleTask = TeamTaskView & { status: Exclude<TeamTaskView['status'], 'deleted'> }

function statusKey(status: VisibleTask['status']): TeamKey {
  switch (status) {
    case 'pending': return 'status.pending'
    case 'in_progress': return 'status.in_progress'
    case 'completed': return 'status.completed'
  }
}

/** Dot state of one task row: a ready pending task waits, a blocked one warns. */
function taskDot(status: VisibleTask['status'], ready: boolean): 'ongoing' | 'done' | 'idle' | 'warning' {
  if (status === 'completed') return 'done'
  if (status === 'in_progress') return 'ongoing'
  return ready ? 'idle' : 'warning'
}

/** Render the Agent-team roster and task board as a read-only history view. */
export function TeamHistoryView({ sessionId, useSession, useSessions, t }: TeamHistoryViewProps) {
  const leadSessionId = useSession(snapshot => snapshot.subagent?.address.parentSessionId) ?? sessionId
  const projections = useSessions(state => state.projectionsBySession)
  const summaries = useSessions(state => state.byId)
  const team = projections[leadSessionId]?.values.agentTeam
  const members = projections[leadSessionId]?.values.subagentCatalog ?? []
  const opening = useSession(snapshot => snapshot.openState === 'loading')
  const listing = useSessions(state => state.phase === 'pending')

  if (team === undefined) {
    return (
      <div className={css.notice} role="status">
        <StateDot state={opening || listing ? 'ongoing' : 'warning'} />
        {t(opening || listing ? 'loading' : 'unavailable')}
      </div>
    )
  }
  const tasks = team.tasks.filter((task): task is VisibleTask => task.status !== 'deleted')
  return (
    <div className={css.body} data-agent-team-history="">
      {team.failure !== undefined && (
        <div className={css.notice} role="alert">
          <StateDot state="error" />
          <span className={css.error}>{t('failure', { message: team.failure })}</span>
        </div>
      )}
      <section>
        <h3>
          {t('roster')}
          <span className={css.count}>{members.length}</span>
        </h3>
        <div className={css.roster}>
          {members.map((member) => {
            const running = summaries[member.id]?.running === true
            const name = member.label ?? ('name' in member ? member.name : undefined) ?? member.id
            return (
              <article key={member.id} className={css.member} aria-disabled="true">
                <span className={css.memberDot}>
                  <StateDot state={running ? 'done' : 'idle'} />
                </span>
                <span className={css.memberText}>
                  <span className={css.memberName}><span className={css.memberNameText}>{name}</span></span>
                  <small>{t(running ? 'memberStatus.running' : 'memberStatus.inactive')}</small>
                </span>
              </article>
            )
          })}
        </div>
      </section>
      <section>
        {tasks.length === 0
          ? (
            <div className={`${css.notice} ${css.insetNotice}`} role="status">
              <StateDot state="idle" />
              {t('empty')}
            </div>
          )
          : (
            <>
              <h3>{t('tasks')}<span className={css.count}>{tasks.length}</span></h3>
              <div className={css.tasks}>
                {tasks.map(task => (
                  <article key={task.id} className={css.task}>
                    <div className={css.taskTitle}>
                      <strong>{task.subject}</strong>
                      <span className={css.taskState}>
                        <StateDot state={taskDot(task.status, task.ready)} />
                        <span>{t(statusKey(task.status))}</span>
                      </span>
                    </div>
                    <p>{task.description}</p>
                    <div className={css.meta}>
                      <span>{task.id}</span>
                      <span>{t('owner')}: {task.ownerName ?? t('unowned')}</span>
                      {task.blockedBy.length > 0 && <span>{t('blockedBy')}: {task.blockedBy.join(', ')}</span>}
                      {task.writeScopes.length > 0 && <span>{t('writeScopes')}: {task.writeScopes.join(', ')}</span>}
                      {task.writeScopeWarnings.map(warning => <span key={warning} className={css.warning}>{warning}</span>)}
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
      </section>
    </div>
  )
}
