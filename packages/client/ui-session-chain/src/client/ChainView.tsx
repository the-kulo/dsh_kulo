/**
 * Session Chain conversation view: the manager Session's newest chain and its
 * bounded task progress. Read-only; it renders the `sessionChain` projection.
 */
import type {} from '@deepseek-ai/dsh-session-chain/client'
import type { ChainStatus, ChainTaskStatus } from '@deepseek-ai/dsh-session-chain/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { NS, type ChainKey } from './locales.ts'
import css from './ChainView.module.css'

/** Full props of the Session Chain view tab. */
export type ChainViewProps = PropsRuntime<'conversation.view'> & PropsLocale<typeof NS>

/** Dot state of one chain. */
function chainDot(status: ChainStatus): 'ongoing' | 'done' | 'idle' | 'warning' {
  switch (status) {
    case 'active': return 'ongoing'
    case 'completed': return 'done'
    case 'blocked': return 'warning'
    case 'aborted': return 'idle'
  }
}

/** Dot state of one task. */
function taskDot(status: ChainTaskStatus): 'ongoing' | 'done' | 'idle' | 'warning' | 'error' {
  switch (status) {
    case 'running': return 'ongoing'
    case 'succeeded': return 'done'
    case 'failed': return 'error'
    case 'retrying': return 'warning'
    case 'pending':
    case 'skipped':
      return 'idle'
  }
}

/** Locale key of one chain status. */
function chainStatusKey(status: ChainStatus): ChainKey {
  switch (status) {
    case 'active': return 'status.active'
    case 'blocked': return 'status.blocked'
    case 'completed': return 'status.completed'
    case 'aborted': return 'status.aborted'
  }
}

/** Locale key of one task status. */
function taskStatusKey(status: ChainTaskStatus): ChainKey {
  switch (status) {
    case 'pending': return 'task.pending'
    case 'running': return 'task.running'
    case 'retrying': return 'task.retrying'
    case 'succeeded': return 'task.succeeded'
    case 'failed': return 'task.failed'
    case 'skipped': return 'task.skipped'
  }
}

/**
 * Render the newest chain of the current Session.
 * @param props - slot runtime and locale props.
 * @returns the chain view or its empty state.
 */
export function ChainView({ sessionId, useSessions, t }: ChainViewProps) {
  const projections = useSessions(state => state.projectionsBySession)
  const value = projections[sessionId]?.values.sessionChain
  const latest = value?.chains.at(-1)
  if (latest === undefined) {
    return (
      <div className={css.notice} role="status">
        <StateDot state="idle" />
        {t('empty')}
      </div>
    )
  }
  return (
    <div className={css.body} data-session-chain="">
      <header className={css.header}>
        <h3>{t('title', { title: latest.title })}</h3>
        <span className={css.status}>
          <StateDot state={chainDot(latest.status)} />
          {t(chainStatusKey(latest.status))}
        </span>
      </header>
      {latest.notice !== undefined && (
        <p className={css.notice} role="status">
          <StateDot state="warning" />
          {latest.notice}
        </p>
      )}
      <ol className={css.tasks}>
        {latest.tasks.map(task => (
          <li key={task.id} className={css.task}>
            <div className={css.taskHead}>
              <strong>{task.id}</strong>
              <span className={css.taskStatus}>
                <StateDot state={taskDot(task.status)} />
                {t(taskStatusKey(task.status))}
              </span>
            </div>
            <p className={css.prompt}>{task.prompt}</p>
            <div className={css.meta}>
              <span>{t('attempt', { attempt: task.attempt })}</span>
              {task.dependsOn.length > 0 && <span>{t('dependencies', { ids: task.dependsOn.join(', ') })}</span>}
              {task.childSessionId !== undefined && <span>{t('child')}: {task.childSessionId}</span>}
            </div>
            {task.result !== undefined && <p className={css.result}>{t('result')}: {task.result.summary}</p>}
            {task.failure !== undefined && (
              <p className={css.failure}>
                {t('failure')}: {task.failure.diagnostic ?? task.failure.stopReason}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}
