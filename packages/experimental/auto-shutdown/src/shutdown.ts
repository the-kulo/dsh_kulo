/**
 * Platform shutdown and abort argv construction plus the subprocess execution
 * that issues them. The watcher decides when; this module owns the command.
 * @module @deepseek-ai/dsh-experimental-auto-shutdown/shutdown
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-subprocess'

/** Grace for the spawned shutdown command itself to report its outcome. */
const SHUTDOWN_COMMAND_GRACE_MS = 10_000

/** Bounded collection for the command's own diagnostics. */
const COLLECT_BYTES = 4_096

/** Largest shutdown countdown Windows accepts. */
const MAX_WINDOWS_COUNTDOWN_SECONDS = 31_536_000

/**
 * Build the shutdown argv for one platform, or return the caller's override.
 * @param platform - Node process platform.
 * @param graceSeconds - countdown the command should arm.
 * @param command - explicit argv override; omission selects the platform default.
 * @returns the argv handed to the subprocess runtime.
 * @throws when the platform has no default command.
 */
export function platformShutdownArgv(
  platform: NodeJS.Platform,
  graceSeconds: number,
  command?: readonly string[],
): readonly string[] {
  if (command !== undefined) return command
  switch (platform) {
    case 'win32':
      return ['shutdown.exe', '/s', '/t', String(Math.max(0, Math.min(MAX_WINDOWS_COUNTDOWN_SECONDS, Math.floor(graceSeconds)))), '/f']
    case 'darwin':
      return ['osascript', '-e', 'tell application "System Events" to shut down']
    case 'linux':
      return ['shutdown', '-h', `+${String(Math.max(1, Math.ceil(graceSeconds / 60)))}`]
    default:
      throw new Error(`auto-shutdown: no default shutdown command for platform "${platform}"`)
  }
}

/**
 * Build the argv that aborts an armed platform countdown.
 * @param platform - Node process platform.
 * @returns the abort argv, or undefined when the platform cannot abort.
 */
export function platformAbortArgv(platform: NodeJS.Platform): readonly string[] | undefined {
  return platform === 'win32' ? ['shutdown.exe', '/a'] : undefined
}

/**
 * Run one shutdown-family command and report its failure.
 * @param ctx - Host context carrying the subprocess service.
 * @param argv - executable and arguments; never shell-interpreted.
 * @returns fulfillment after the command exits zero.
 * @throws when the command exits non-zero or the spawn fails.
 */
export async function runShutdownCommand(ctx: Context, argv: readonly string[]): Promise<void> {
  const handle = ctx.subprocess.spawn({
    argv,
    cwd: process.cwd(),
    stdio: {
      stdin: 'ignore',
      stdout: { maxBytes: COLLECT_BYTES },
      stderr: { maxBytes: COLLECT_BYTES },
    },
    graceMs: SHUTDOWN_COMMAND_GRACE_MS,
  })
  try {
    const outcome = await handle.done
    if (outcome.exitCode !== 0) {
      const diagnostic = (handle.collected.stderr?.readFrom(0).text ?? '').trim()
        || (handle.collected.stdout?.readFrom(0).text ?? '').trim()
      throw new Error(`"${argv.join(' ')}" exited ${String(outcome.exitCode)}${diagnostic === '' ? '' : `: ${diagnostic}`}`)
    }
  } catch (error) {
    handle.terminate()
    throw error
  }
}
