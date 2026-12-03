/**
 * One 即梦 account read: resolve the local `dreamina-canvas` CLI, run
 * `auth account`, and validate the JSON document it prints. The CLI owns
 * authorization; this module never reads or stores its credentials.
 * @module @deepseek-ai/dsh-dreamina-account/cli
 */

import { delimiter, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { SubprocessOutcome } from '@deepseek-ai/dsh-subprocess'
import type {
  DreaminaAccountReady,
  DreaminaAccountUnavailable,
  DreaminaAccountView,
  DreaminaCreditBatch,
  DreaminaModel,
  DreaminaModelResolution,
  DreaminaModelType,
} from './types.ts'

/** Executable template and deadline for one read. */
export interface DreaminaQueryConfig {
  /** Executable followed by fixed leading arguments; never shell-interpreted. */
  readonly command: readonly string[]
  /** Deadline for the whole read, including process startup. */
  readonly timeoutMs: number
}

/** Bounded collection for the CLI's JSON document. */
const STDOUT_MAX_BYTES = 64 * 1024
/** Bounded collection for the CLI's diagnostics. */
const STDERR_MAX_BYTES = 16 * 1024
/** Grace the subprocess provider needs to drain the CLI after a deadline. */
const TERMINATE_GRACE_MS = 10_000
/** CLI exit code for a command that requires login. */
const EXIT_NEEDS_LOGIN = 11

/** The exact diagnostic of a failure, including a non-Error rejection. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A non-empty string field, or undefined when absent or empty. */
function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** The CLI's envelope: a success flag, its data, and an optional diagnostic. */
interface CliEnvelope {
  readonly ok: boolean
  readonly data?: unknown
  readonly message: string | null
}

/** Parse the CLI's JSON envelope, or undefined when it is not one. */
function parseEnvelope(text: string): CliEnvelope | undefined {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (_error) {
    // A transport or CLI failure produced no document; the caller reports stderr.
    return undefined
  }
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.ok !== 'boolean') return undefined
  const error = typeof record.error === 'object' && record.error !== null
    ? (record.error as Record<string, unknown>) : undefined
  return { ok: record.ok, data: record.data, message: optionalString(error?.message) ?? null }
}

/**
 * Project the CLI's `data` object, rejecting any shape this release cannot read.
 * @param data - envelope `data` field.
 * @param syncedAt - instant the read completed.
 * @returns the ready view, or undefined when a required field is missing.
 */
export function readyFrom(data: unknown, syncedAt: string): DreaminaAccountReady | undefined {
  if (typeof data !== 'object' || data === null) return undefined
  const record = data as Record<string, unknown>
  const displayName = optionalString(record.displayName)
  const credits = typeof record.credits === 'object' && record.credits !== null
    ? (record.credits as Record<string, unknown>) : undefined
  const available = optionalString(credits?.available)
  if (displayName === undefined || available === undefined) return undefined
  const details = credits?.details
  if (details !== undefined && !Array.isArray(details)) return undefined
  const batches: DreaminaCreditBatch[] = []
  for (const item of details ?? []) {
    if (typeof item !== 'object' || item === null) return undefined
    const entry = item as Record<string, unknown>
    const batchAvailable = optionalString(entry.available)
    const expiresAt = optionalString(entry.expiresAt)
    if (batchAvailable === undefined || expiresAt === undefined) return undefined
    batches.push({ available: batchAvailable, expiresAt })
  }
  return {
    status: 'ready',
    displayName,
    credits: available,
    batches,
    vip: record.isVip === true,
    vipLevel: optionalString(record.vipLevel) ?? null,
    vipExpiresAt: optionalString(record.vipLevelExpiresAt) ?? null,
    syncedAt,
  }
}

/** One unavailable view; every failure names its reason and an optional diagnostic. */
function unavailable(reason: DreaminaAccountUnavailable['reason'], message: string | null): DreaminaAccountUnavailable {
  return { status: 'unavailable', reason, message }
}

/**
 * PATH override adding the conventional per-user executable directory. A host
 * started before a user-level CLI was installed does not carry the user's
 * current PATH, so the reader probes that directory before reporting a miss.
 * @returns the override, or undefined on a platform without the convention.
 */
function userLookupPath(): Record<string, string> | undefined {
  const home = process.env.USERPROFILE ?? process.env.HOME
  if (home === undefined) return undefined
  const directory = process.platform === 'win32' ? join(home, 'bin') : join(home, '.local', 'bin')
  const base = process.env.PATH ?? ''
  return { PATH: base === '' ? directory : `${base}${delimiter}${directory}` }
}

/**
 * Resolve the configured program, retrying once with the per-user lookup PATH.
 * @param ctx - Host carrying the subprocess runtime.
 * @param program - executable or bare PATH name from the configuration.
 * @param deadline - read deadline shared with the spawn.
 * @returns the canonical executable path.
 * @throws when neither lookup resolves an executable.
 */
async function resolveProgram(ctx: Context, program: string, deadline: AbortSignal): Promise<string> {
  try {
    return await ctx.subprocess.resolveExecutable(program, undefined, deadline)
  } catch (error) {
    const env = userLookupPath()
    if (env === undefined) throw error
    return ctx.subprocess.resolveExecutable(program, env, deadline)
  }
}

/** One classified CLI run; a resolve or spawn failure never reaches the envelope. */
type CliRun =
  | {
    readonly kind: 'unavailable'
    readonly reason: DreaminaAccountUnavailable['reason']
    readonly message: string | null
  }
  | {
    readonly kind: 'done'
    readonly outcome: SubprocessOutcome
    readonly stdout: string
    readonly stderr: string
    readonly timedOut: boolean
  }

/**
 * Resolve the program and run one command, classifying every pre-envelope failure.
 * @param ctx - Host carrying the subprocess runtime.
 * @param config - executable template and deadline.
 * @param args - subcommand and flags after the configured leading arguments.
 * @returns the classified run.
 */
async function runCli(ctx: Context, config: DreaminaQueryConfig, args: readonly string[]): Promise<CliRun> {
  const [program, ...leading] = config.command
  if (program === undefined) return { kind: 'unavailable', reason: 'failed', message: 'dreamina-account: command is empty' }
  const deadline = AbortSignal.timeout(config.timeoutMs)
  let executable: string
  try {
    executable = await resolveProgram(ctx, program, deadline)
  } catch (error) {
    return { kind: 'unavailable', reason: deadline.aborted ? 'timeout' : 'cli-not-found', message: messageOf(error) }
  }
  const handle = ctx.subprocess.spawn({
    argv: [executable, ...leading, ...args],
    cwd: process.cwd(),
    stdio: {
      stdin: 'ignore',
      stdout: { maxBytes: STDOUT_MAX_BYTES },
      stderr: { maxBytes: STDERR_MAX_BYTES },
    },
    graceMs: Math.max(config.timeoutMs, TERMINATE_GRACE_MS),
    signal: deadline,
  })
  let outcome: SubprocessOutcome
  try {
    outcome = await handle.done
  } catch (error) {
    handle.terminate()
    return { kind: 'unavailable', reason: deadline.aborted ? 'timeout' : 'failed', message: messageOf(error) }
  }
  return {
    kind: 'done',
    outcome,
    stdout: handle.collected.stdout?.readFrom(0).text ?? '',
    stderr: handle.collected.stderr?.readFrom(0).text ?? '',
    timedOut: deadline.aborted,
  }
}

/**
 * Run one account read and classify its failure.
 * @param ctx - Host carrying the subprocess runtime.
 * @param config - executable template and deadline.
 * @returns the account snapshot, or an `unavailable` view naming why not.
 */
export async function queryDreaminaAccount(ctx: Context, config: DreaminaQueryConfig): Promise<DreaminaAccountView> {
  const run = await runCli(ctx, config, ['auth', 'account', '--format', 'json'])
  if (run.kind === 'unavailable') return unavailable(run.reason, run.message)
  const { outcome, stdout, stderr, timedOut } = run
  if (timedOut) return unavailable('timeout', null)
  const envelope = parseEnvelope(stdout)
  const detail = envelope?.message ?? (stderr.trim() || null)
  if (outcome.exitCode !== 0) {
    if (outcome.exitCode === EXIT_NEEDS_LOGIN) return unavailable('not-signed-in', detail)
    return unavailable('failed', detail ?? `dreamina-canvas exited ${String(outcome.exitCode)}`)
  }
  if (envelope === undefined || !envelope.ok) {
    return unavailable('failed', detail ?? 'dreamina-canvas returned no account document')
  }
  const ready = readyFrom(envelope.data, new Date().toISOString())
  return ready ?? unavailable('failed', 'dreamina-canvas returned an unrecognized account document')
}

/** The catalog types this release can read; anything else is ignored. */
const MODEL_TYPES: ReadonlySet<string> = new Set(['image', 'video', 'audio', 'model3d'])

/**
 * Project one catalog item, rejecting any shape this release cannot read.
 * @param value - one entry of the CLI's `data.items` array.
 * @returns the model, or undefined when a required field is missing.
 */
export function dreaminaModelFrom(value: unknown): DreaminaModel | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Record<string, unknown>
  const type = record.type
  const model = optionalString(record.model)
  const displayName = optionalString(record.displayName)
  if (typeof type !== 'string' || !MODEL_TYPES.has(type) || model === undefined || displayName === undefined) return undefined
  const aliases = Array.isArray(record.aliases)
    ? record.aliases.filter((alias): alias is string => typeof alias === 'string' && alias.length > 0)
    : []
  return { type: type as DreaminaModelType, model, displayName, aliases }
}

/** A catalog model id: letters, digits, dot, underscore, and hyphen, never a flag. */
const MODEL_ID_PATTERN = /^[A-Za-z0-9._-]+$/

/**
 * Resolve one 即梦 model id against the live catalog. The CLI resolves canonical
 * ids and aliases in a single call and answers an empty list for an unknown name.
 * @param ctx - Host carrying the subprocess runtime.
 * @param config - executable template and deadline.
 * @param id - canonical model id or catalog alias.
 * @returns the resolution, distinguishing an unknown id from an unreadable CLI.
 */
export async function queryDreaminaModel(
  ctx: Context,
  config: DreaminaQueryConfig,
  id: string,
): Promise<DreaminaModelResolution> {
  if (!MODEL_ID_PATTERN.test(id)) return { status: 'unknown' }
  const run = await runCli(ctx, config, ['model', 'ls', id, '--format', 'json'])
  if (run.kind === 'unavailable') return { status: 'unavailable', reason: run.reason, message: run.message }
  if (run.timedOut) return { status: 'unavailable', reason: 'timeout', message: null }
  const envelope = parseEnvelope(run.stdout)
  const data = envelope?.ok ? envelope.data : undefined
  const items = typeof data === 'object' && data !== null
    ? (data as Record<string, unknown>).items
    : undefined
  if (envelope === undefined || !envelope.ok || !Array.isArray(items)) {
    return { status: 'unavailable', reason: 'failed', message: envelope?.message ?? null }
  }
  const models = items
    .map(dreaminaModelFrom)
    .filter((model): model is DreaminaModel => model !== undefined)
  const resolved = models.find(model => model.model === id)
    ?? models.find(model => model.aliases.includes(id))
    ?? models[0]
  return resolved === undefined ? { status: 'unknown' } : { status: 'resolved', model: resolved }
}
