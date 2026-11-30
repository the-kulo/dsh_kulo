/** Host-owned GLiClass model router: spawns and supervises the local server. */
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { SubprocessHandle, SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import {
  MODEL_ROUTER_LABELS,
  classifyWithModelRouter,
  type ModelRouterClassification,
} from './model-router.ts'

const SCRIPT = fileURLToPath(new URL('../python/gliclass_router_server.py', import.meta.url))

/** Package root, one level above both `src/` and the bundled `lib/`. */
const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))

/** Bundled checkpoint directory; gitignored because weights are deployment-local. */
const DEFAULT_MODEL_DIR = join(PACKAGE_ROOT, 'models', 'gliclass-router-0.6B-v1.0')

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Local model router classifier; mounted but inert while disabled. */
    subagentModelRouter: ModelRouterService
  }
}

/** Deployment choices for the local model router. */
export interface Config {
  /** Whether automatic routing may consult the router; default off. */
  enabled: boolean
  /** Warm the router in the background at composition start, before the first delegation. */
  warmup: boolean
  /** Conda executable used to enter the router environment. */
  conda: string
  /** Conda environment carrying `gliclass`, `transformers`, and torch. */
  condaEnv: string
  /** Local GLiClass router checkpoint directory. */
  modelDir: string
  /** Loopback port; `0` lets the OS assign one reported in the ready frame. */
  port: number
  /** Label set the router scores; the nature is the text before the colon. */
  labels: string[]
  /** Per-call wall-clock budget in milliseconds. */
  timeoutMs: number
  /** Startup deadline for spawning the server and loading the checkpoint. */
  prepareTimeoutMs: number
  /** Termination grace for the managed router process. */
  graceMs: number
  /** Readiness and stderr capture cap in bytes. */
  maxLogBytes: number
}

/** One live router process and its loopback URL. */
interface Worker {
  readonly handle: SubprocessHandle
  readonly url: string
}

/** Wait for a cancellable operation without losing ownership of its settlement. */
function waitFor<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const abort = (): void => reject(signal.reason instanceof Error ? signal.reason : new Error('model router wait cancelled'))
    signal.addEventListener('abort', abort, { once: true })
    void pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/**
 * Read one bounded readiness frame and reject exit before readiness.
 * @param handle - newly spawned router with piped stdout.
 * @param limit - maximum readiness bytes.
 * @param signal - startup deadline or caller cancellation.
 * @returns the loopback URL the router bound.
 */
async function readReady(handle: SubprocessHandle, limit: number, signal: AbortSignal): Promise<string> {
  if (!handle.stdout) throw new Error('model router stdout is unavailable')
  signal.throwIfAborted()
  const stdout = handle.stdout
  let text = ''
  const pending = Promise.withResolvers<string>()
  const onData = (chunk: Buffer): void => {
    text += chunk.toString('utf8')
    if (Buffer.byteLength(text) > limit) {
      pending.reject(new Error('model router readiness exceeded its byte limit'))
      return
    }
    const end = text.indexOf('\n')
    if (end < 0) return
    try {
      const frame = JSON.parse(text.slice(0, end)) as { readonly url?: unknown }
      if (typeof frame.url !== 'string' || frame.url.length === 0) throw new Error('missing url')
      pending.resolve(frame.url)
    } catch (error: unknown) {
      pending.reject(new Error('invalid model router readiness frame', { cause: error }))
    }
  }
  stdout.on('data', onData)
  stdout.on('error', pending.reject)
  void handle.done.then(() => {
    pending.reject(new Error(`model router exited before readiness: ${handle.collected.stderr?.readFrom(0).text}`))
  }, pending.reject)
  try {
    return await waitFor(pending.promise, signal)
  } finally {
    stdout.off('data', onData)
    stdout.off('error', pending.reject)
    stdout.resume()
  }
}

/**
 * Owns the router process configuration, lifecycle, and classification.
 * Startup is single-flight — eagerly at composition start when `warmup` is on,
 * otherwise on the first classification — and every failure logs and resolves
 * undefined so callers keep the keyword classifier.
 */
export class ModelRouterService extends Service {
  static Config = z.object({
    enabled: z.boolean().default(false),
    warmup: z.boolean().default(true),
    conda: z.string().min(1).default('conda'),
    condaEnv: z.string().min(1).default('pytorch'),
    modelDir: z.string().min(1).default(DEFAULT_MODEL_DIR),
    port: z.number().step(1).min(0).max(65535).default(0),
    labels: z.array(z.string().min(1)).default([...MODEL_ROUTER_LABELS]),
    timeoutMs: z.number().step(1).min(1).max(60000).default(1500),
    prepareTimeoutMs: z.number().step(1).min(1).max(600000).default(120000),
    graceMs: z.number().step(1).min(1).max(60000).default(5000),
    maxLogBytes: z.number().step(1).min(1024).default(65536),
  })

  private readonly enabled: boolean
  private readonly warmup: boolean
  private readonly conda: string
  private readonly condaEnv: string
  private readonly modelDir: string
  private readonly port: number
  private readonly labels: readonly string[]
  private readonly timeoutMs: number
  private readonly prepareTimeoutMs: number
  private readonly graceMs: number
  private readonly maxLogBytes: number
  private readonly lifetime = new AbortController()
  private current: Worker | undefined
  private starting: Promise<Worker | undefined> | undefined

  /**
   * @param ctx - the service's own context.
   * @param config - resolved router configuration.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'subagentModelRouter')
    if (config.enabled && config.modelDir.length === 0) {
      throw new Error('subagent-model-router: enabled requires a modelDir checkpoint')
    }
    this.enabled = config.enabled
    this.warmup = config.warmup
    this.conda = config.conda
    this.condaEnv = config.condaEnv
    this.modelDir = config.modelDir
    this.port = config.port
    this.labels = [...config.labels]
    this.timeoutMs = config.timeoutMs
    this.prepareTimeoutMs = config.prepareTimeoutMs
    this.graceMs = config.graceMs
    this.maxLogBytes = config.maxLogBytes
  }

  protected async [Service.init](): Promise<void> {
    this.ctx.effect(() => () => {
      this.lifetime.abort()
      const worker = this.current
      this.current = undefined
      if (worker === undefined) return
      worker.handle.terminate()
      void worker.handle.waitForExit().then(() => undefined, (error: unknown) => {
        this.ctx.logger.warn('subagent-model-router: router process teardown failed', error)
      })
    }, 'subagent-model-router: managed router process')
    // `subprocess` activates after this service's fiber; inject waits for it so
    // the warmup never observes an empty service store.
    this.ctx.inject(['subprocess'], () => {
      if (this.enabled && this.warmup) void this.worker().then(() => undefined, () => undefined)
    })
  }

  /**
   * Classify one task text through the managed router.
   * @param text - Task description and prompt.
   * @param signal - Caller cancellation.
   * @returns The classification, or undefined when disabled or unavailable.
   */
  classify(text: string, signal?: AbortSignal): Promise<ModelRouterClassification | undefined> {
    if (!this.enabled) return Promise.resolve(undefined)
    return this.worker().then(worker => worker === undefined
      ? undefined
      : classifyWithModelRouter(text, {
        endpoint: worker.url,
        labels: this.labels,
        timeoutMs: this.timeoutMs,
      }, signal))
  }

  /**
   * Resolve the live worker, starting it at most once per settled attempt.
   * @returns the worker, or undefined when the router cannot run.
   */
  private worker(): Promise<Worker | undefined> {
    if (this.current !== undefined) return Promise.resolve(this.current)
    this.starting ??= this.start().then(worker => {
      this.starting = undefined
      return worker
    }, (error: unknown) => {
      this.starting = undefined
      this.ctx.logger.warn('subagent-model-router: router startup failed', error)
      return undefined
    })
    return this.starting
  }

  /**
   * Spawn the router server and await its readiness frame.
   * @returns the live worker, or undefined when startup fails.
   */
  private async start(): Promise<Worker | undefined> {
    const subprocess = this.ctx.get('subprocess') as SubprocessRuntime | undefined
    if (subprocess === undefined) {
      this.ctx.logger.warn('subagent-model-router: ctx.subprocess is not mounted; automatic routing stays on keywords')
      return undefined
    }
    const deadline = AbortSignal.timeout(this.prepareTimeoutMs)
    const signal = AbortSignal.any([this.lifetime.signal, deadline])
    let conda: string
    try {
      conda = await subprocess.resolveExecutable(this.conda, undefined, signal)
    } catch (error: unknown) {
      this.ctx.logger.warn(`subagent-model-router: cannot resolve conda "${this.conda}"`, error)
      return undefined
    }
    const handle = subprocess.spawn({
      argv: [
        conda, 'run', '--no-capture-output', '-n', this.condaEnv,
        'python', SCRIPT, '--model-dir', this.modelDir, '--port', String(this.port),
      ],
      cwd: process.cwd(),
      graceMs: this.graceMs,
      stdio: { stdin: 'ignore', stdout: 'pipe', stderr: { maxBytes: this.maxLogBytes } },
      signal,
    })
    try {
      const url = await readReady(handle, this.maxLogBytes, signal)
      const worker: Worker = { handle, url }
      this.current = worker
      void handle.done.then(() => {
        if (this.current === worker) this.current = undefined
      }, () => {
        if (this.current === worker) this.current = undefined
      })
      return worker
    } catch (error: unknown) {
      handle.terminate()
      await handle.waitForExit()
      this.ctx.logger.warn('subagent-model-router: router process did not become ready', error)
      return undefined
    }
  }
}

export const name = 'subagent-model-router'
export default ModelRouterService
