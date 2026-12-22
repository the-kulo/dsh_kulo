/**
 * Armed whole-host shutdown after every agent and background job has been idle
 * for a stable window. The plugin is deployment-owned and disarmed by default.
 * The Settings page and `/shutdown` write the same persisted profile entry, so
 * every session and browser window observes one switch.
 *
 * Quiescence follows the SDK server's idle wait: a snapshot of every live
 * agent must reach `whenIdle()` with its `session.seq` unchanged, because a
 * public `idle` status also covers maintenance tasks. Background jobs are read
 * from the registry at the same instant. The first qualifying idle moment arms
 * the platform countdown; any later activity aborts it.
 *
 * @module @deepseek-ai/dsh-experimental-auto-shutdown
 */

import type { Context, Volatile } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import z from '@deepseek-ai/schemastery'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { JobId, JobRegistry, JobView } from '@deepseek-ai/dsh-jobs'
import { CommandDefinitionId } from '@deepseek-ai/dsh-commands'
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-settings'
import type { ResolvedConfig } from './types.ts'
import { idleWindowElapsed, isActiveJobStatus, isQuiescent } from './idle.ts'
import type { IdleAgentSnapshot } from './idle.ts'
import { platformAbortArgv, platformShutdownArgv, runShutdownCommand } from './shutdown.ts'

export type { ResolvedConfig } from './types.ts'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'auto-shutdown'

/** Capability services the watcher requires; the job registry is optional. */
export const inject = ['agents', 'subprocess', 'commands', 'settings']

/** Default stable idle window before a shutdown countdown. */
export const DEFAULT_IDLE_MS = 300_000

/** Default system shutdown countdown, also the cancellation window. */
export const DEFAULT_GRACE_SECONDS = 60

const USAGE = 'Usage: /shutdown [arm|disarm|status]'
const SETTINGS_NAMESPACE = 'auto-shutdown'

/** Deployment-owned auto-shutdown configuration; every field is optional. */
export interface Config {
  /**
   * Arm the watcher. While false the plugin still registers its `/shutdown`
   * command and accepts live Settings changes. Defaults to false.
   */
  armed?: Volatile<boolean>
  /**
   * Stable whole-host idle window in milliseconds that must elapse after the
   * last observed activity before a shutdown countdown starts. Defaults to
   * 300000 (5 minutes).
   */
  idleMs?: Volatile<number>
  /**
   * System shutdown countdown in seconds. The platform command receives it as
   * its timeout, so the operator can still cancel the shutdown. Defaults to 60.
   */
  graceSeconds?: Volatile<number>
  /**
   * Log the countdown and its completion instead of executing the shutdown
   * command. Defaults to true.
   */
  dryRun?: Volatile<boolean>
  /**
   * Require observed work — an agent turn or a background job — in this
   * process before a quiet host may shut down. Defaults to true.
   */
  requireWork?: Volatile<boolean>
  /**
   * Explicit shutdown argv replacing the platform default. The plugin's own
   * countdown still runs, so an override must implement that timeout itself.
   */
  command?: string[]
}

/** Schemastery config for Loader defaults and generated configuration docs. */
export const Config = z.object({
  armed: z.boolean().default(false).volatile(),
  idleMs: z.number().step(1).min(1000).max(MAX_TIMER_DELAY_MS).default(DEFAULT_IDLE_MS).volatile(),
  graceSeconds: z.number().step(1).min(0).max(Math.floor(MAX_TIMER_DELAY_MS / 1000)).default(DEFAULT_GRACE_SECONDS).volatile(),
  dryRun: z.boolean().default(true).volatile(),
  requireWork: z.boolean().default(true).volatile(),
  command: z.array(z.string().min(1)).required(false),
})

/**
 * Snapshot the current values behind the live configuration references.
 * @param config - validated Loader configuration.
 * @returns the resolved values for one watch cycle.
 */
export function resolveConfig(config: Config): ResolvedConfig {
  return {
    armed: config.armed?.get() ?? false,
    idleMs: config.idleMs?.get() ?? DEFAULT_IDLE_MS,
    graceSeconds: config.graceSeconds?.get() ?? DEFAULT_GRACE_SECONDS,
    dryRun: config.dryRun?.get() ?? true,
    requireWork: config.requireWork?.get() ?? true,
    // Schemastery coerces an absent optional list to `[]`; an empty list is no
    // explicit override, so the platform default command applies.
    command: config.command !== undefined && config.command.length > 0 ? config.command : undefined,
  }
}

/**
 * Install the `/shutdown` command and live idle watch. Settings writes update
 * the Volatile fields in place, without remounting this plugin or any agent.
 * @param ctx - Host context carrying the agent registry, subprocess runtime, command registry, and settings writer.
 * @param config - armed gate, idle window, countdown, dry run, and command override.
 */
export function apply(ctx: Context, config: Config): void {
  let resolved = resolveConfig(config)
  const jobs: JobRegistry | undefined = ctx.get('jobs')
  let sawWork = false
  let lastActivityAt = Date.now()
  let idleTimer: NodeJS.Timeout | undefined
  let countdownTimer: NodeJS.Timeout | undefined
  let countdownActive = false
  let countdownExecuted = false
  let confirmToken = 0
  let stopping = false

  const clearIdleTimer = (): void => {
    if (idleTimer !== undefined) {
      clearTimeout(idleTimer)
      idleTimer = undefined
    }
  }

  /** Count jobs that still occupy the host across every live owner and unowned. */
  const activeJobCount = (): number => {
    if (jobs === undefined) return 0
    const active = new Set<JobId>()
    const collect = (views: readonly JobView[]): void => {
      for (const view of views) if (isActiveJobStatus(view.status)) active.add(view.id)
    }
    for (const agent of ctx.agents.list()) collect(jobs.list(agent.session.id))
    collect(jobs.list())
    return active.size
  }

  /** Abort an armed countdown; a platform without an abort verb only stops watching. */
  const cancelCountdown = (): void => {
    if (!countdownActive) return
    countdownActive = false
    const executed = countdownExecuted
    countdownExecuted = false
    if (countdownTimer !== undefined) {
      clearTimeout(countdownTimer)
      countdownTimer = undefined
    }
    if (!executed) return
    const argv = platformAbortArgv(process.platform)
    if (argv === undefined) return
    void runShutdownCommand(ctx, argv).catch((error: unknown) => {
      ctx.logger.warn(`auto-shutdown: could not abort the shutdown countdown: ${String(error)}`)
    })
  }

  /** Arm the platform countdown and keep the watch live for its cancellation window. */
  const beginCountdown = (): void => {
    clearIdleTimer()
    countdownActive = true
    countdownExecuted = !resolved.dryRun
    countdownTimer = setTimeout(() => {
      countdownTimer = undefined
      countdownActive = false
      countdownExecuted = false
      if (resolved.dryRun) {
        ctx.logger.info('auto-shutdown: dry run finished; a real run would shut the system down now')
      }
    }, resolved.graceSeconds * 1000)
    ctx.logger.info(`auto-shutdown: all work idle; system shutdown in ${String(resolved.graceSeconds)}s${resolved.dryRun ? ' (dry run)' : ''}`)
    if (resolved.dryRun) return
    const argv = platformShutdownArgv(process.platform, resolved.graceSeconds, resolved.command)
    void runShutdownCommand(ctx, argv).catch((error: unknown) => {
      countdownActive = false
      countdownExecuted = false
      if (countdownTimer !== undefined) {
        clearTimeout(countdownTimer)
        countdownTimer = undefined
      }
      ctx.logger.error(`auto-shutdown: shutdown command failed: ${String(error)}`)
    })
  }

  /**
   * Re-read the host and continue the watch. The asynchronous half re-checks
   * the exact snapshot after `whenIdle()`, so a maintenance task that kept a
   * public `idle` status cannot arm a shutdown.
   */
  const reevaluate = (): void => {
    if (stopping || !resolved.armed || countdownActive) return
    const token = ++confirmToken
    const agents: readonly Agent[] = ctx.agents.list()
    const snapshots: readonly IdleAgentSnapshot[] = agents.map(agent => ({ status: agent.status, seq: agent.session.seq }))
    void (async () => {
      await Promise.all(agents.map(agent => agent.whenIdle().catch(() => undefined)))
      if (token !== confirmToken || stopping || !resolved.armed) return
      const stable = agents.every((agent, index) => {
        const snapshot = snapshots[index]
        return snapshot !== undefined
          && ctx.agents.get(agent.id) === agent
          && agent.status === 'idle'
          && agent.session.seq === snapshot.seq
      })
      const current: readonly IdleAgentSnapshot[] = agents.map(agent => ({ status: agent.status, seq: agent.session.seq }))
      if (!stable || !isQuiescent(current, activeJobCount())) return
      if (resolved.requireWork && !sawWork) return
      if (!idleWindowElapsed(Date.now(), lastActivityAt, resolved.idleMs)) {
        clearIdleTimer()
        idleTimer = setTimeout(() => {
          idleTimer = undefined
          reevaluate()
        }, Math.max(0, lastActivityAt + resolved.idleMs - Date.now()))
        return
      }
      beginCountdown()
    })().catch((error: unknown) => {
      ctx.logger.warn(`auto-shutdown: quiescence check failed: ${String(error)}`)
    })
  }

  /** Record host activity: a turn started or a job occupies the host. */
  const noteActivity = (): void => {
    sawWork = true
    lastActivityAt = Date.now()
    cancelCountdown()
    reevaluate()
  }

  /** Stop every timer and invalidate the in-flight quiescence check. */
  const stopWatch = (): void => {
    confirmToken += 1
    clearIdleTimer()
    cancelCountdown()
  }

  /** One status block shared by `/shutdown` and its arm/disarm acknowledgements. */
  const statusText = (savedArmed = resolved.armed): string => [
    `Auto shutdown: ${savedArmed ? 'armed' : 'disarmed'}`,
    `Idle window: ${String(resolved.idleMs)} ms`,
    `Countdown: ${String(resolved.graceSeconds)} s`,
    `Dry run: ${resolved.dryRun ? 'on' : 'off'}`,
    `Command: ${resolved.command === undefined ? '(platform default)' : resolved.command.join(' ')}`,
  ].join('\n')

  /** Persist `/shutdown [arm|disarm|status]` through the same profile entry as Settings. */
  const executeCommand = async (invocation: CommandInvocation): Promise<CommandResult> => {
    const input = invocation.rawInput.trim().toLowerCase()
    if (input === '' || input === 'status') return { kind: 'success', text: statusText() }
    if (input === 'arm' || input === 'on' || input === 'disarm' || input === 'off') {
      const next = input === 'arm' || input === 'on'
      try {
        await ctx.settings.update(SETTINGS_NAMESPACE, { armed: next })
        return { kind: 'success', text: statusText(next) }
      } catch (error: unknown) {
        ctx.logger.warn('auto-shutdown: could not save the armed setting: %s', error)
        return { kind: 'error', text: 'The setting could not be saved. Open Settings → General → Auto shutdown and retry.' }
      }
    }
    return { kind: 'error', text: `Unknown option "${invocation.rawInput.trim()}". ${USAGE}` }
  }

  ctx.effect(() => {
    const disposers: (() => void)[] = [
      ctx.commands.register({
        definitionId: CommandDefinitionId('@deepseek-ai/dsh-experimental-auto-shutdown'),
        name: 'shutdown',
        description: 'Arm or disarm automatic shutdown after the host goes idle',
        input: { hint: '[arm|disarm|status]' },
        handler: executeCommand,
      }),
      ctx.on('agent/status', ({ status }) => {
        if (status === 'running') noteActivity()
        else reevaluate()
      }),
      ctx.on('agent/created', () => { reevaluate() }),
      ctx.on('agent/disposed', () => { reevaluate() }),
      ctx.on('loader/volatile-update', () => {
        const wasArmed = resolved.armed
        resolved = resolveConfig(config)
        stopWatch()
        if (wasArmed !== resolved.armed) {
          ctx.logger.info(`auto-shutdown: ${resolved.armed ? 'armed' : 'disarmed'}`)
        }
        reevaluate()
      }),
    ]
    if (jobs !== undefined) {
      disposers.push(jobs.events.subscribe({ owners: 'all' }, (event) => {
        if (event.type === 'registered' || event.type === 'progress' || event.type === 'stopping') noteActivity()
        else reevaluate()
      }))
    }
    if (resolved.armed) reevaluate()
    return () => {
      stopping = true
      stopWatch()
      for (const dispose of disposers) dispose()
    }
  })
}
