import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createServer, type Server } from 'node:http'
import { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type {
  SubprocessHandle,
  SubprocessOutcome,
  SubprocessSpawnSpec,
  SubprocessTerminalEnvironment,
  SubprocessTerminalHandle,
} from '@deepseek-ai/dsh-subprocess'
import ModelRouterService, { type Config } from '../src/model-router-service.ts'
import { MODEL_ROUTER_LABELS } from '../src/model-router.ts'

/** Scripted subprocess: emits one readiness frame and records the spawn. */
class FakeSubprocess extends SubprocessRuntime {
  readonly spawned: SubprocessSpawnSpec[] = []
  terminated = 0
  private readonly settled = Promise.withResolvers<SubprocessOutcome>()

  constructor(ctx: Context, private readonly url: string) {
    super(ctx)
  }

  resolveExecutable(command: string): Promise<string> {
    return Promise.resolve(command)
  }

  async terminalEnvironment(): Promise<SubprocessTerminalEnvironment> {
    throw new Error('not used in this test')
  }

  spawn(spec: SubprocessSpawnSpec): SubprocessHandle {
    this.spawned.push(spec)
    return {
      stdin: undefined,
      stdout: Readable.from([`{"url":"${this.url}"}\n`]),
      stderr: undefined,
      control: undefined,
      collected: { stderr: { readFrom: () => ({ text: '', nextOffset: 0, lossy: false }) } },
      done: this.settled.promise,
      terminate: () => {
        this.terminated++
        this.settled.resolve({ exitCode: null, signal: 'SIGTERM' })
      },
      waitForExit: () => Promise.resolve(true),
    }
  }

  async spawnTerminal(): Promise<SubprocessTerminalHandle> {
    throw new Error('not used in this test')
  }
}

const config = (overrides: Partial<Config> = {}): Config => ({
  enabled: true,
  warmup: true,
  conda: 'conda',
  condaEnv: 'pytorch',
  modelDir: '/models/router',
  port: 0,
  labels: [...MODEL_ROUTER_LABELS],
  timeoutMs: 1000,
  prepareTimeoutMs: 5000,
  graceMs: 1000,
  maxLogBytes: 4096,
  ...overrides,
})

async function listen(): Promise<{ server: Server; url: string }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ top: 'test: writing tests', scores: { test: 0.9 } }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { server, url: `http://127.0.0.1:${port}` }
}

describe('ModelRouterService', () => {
  it('spawns the server, reads readiness, classifies, and tears down', async () => {
    const { server, url } = await listen()
    try {
      const ctx = new Context()
      const fake = new FakeSubprocess(ctx, url)
      const fiber = await ctx.plugin(ModelRouterService, config({ warmup: false }))
      const router = ctx.get('subagentModelRouter')
      assert.ok(router)
      const result = await router.classify('给这个函数补单元测试')
      assert.deepEqual(result, { nature: 'test', scores: { test: 0.9 } })
      assert.equal(fake.spawned.length, 1)
      assert.equal(fake.spawned[0]?.argv[0], 'conda')
      assert.deepEqual(fake.spawned[0]?.argv.slice(1, 5), ['run', '--no-capture-output', '-n', 'pytorch'])
      assert.equal(fake.spawned[0]?.argv[5], 'python')
      assert.ok(String(fake.spawned[0]?.argv[6]).endsWith('gliclass_router_server.py'))
      assert.deepEqual(fake.spawned[0]?.argv.slice(7), ['--model-dir', '/models/router', '--port', '0'])
      await fiber.dispose()
      assert.equal(fake.terminated, 1)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  it('warms the router in the background when enabled', async () => {
    const { server, url } = await listen()
    try {
      const ctx = new Context()
      const fake = new FakeSubprocess(ctx, url)
      const fiber = await ctx.plugin(ModelRouterService, config({ warmup: true }))
      await new Promise(resolve => setTimeout(resolve, 50))
      assert.equal(fake.spawned.length, 1)
      const router = ctx.get('subagentModelRouter')
      assert.ok(router)
      const result = await router.classify('给这个函数补单元测试')
      assert.deepEqual(result, { nature: 'test', scores: { test: 0.9 } })
      assert.equal(fake.spawned.length, 1)
      await fiber.dispose()
      assert.equal(fake.terminated, 1)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  it('stays inert while disabled', async () => {
    const { server, url } = await listen()
    try {
      const ctx = new Context()
      const fake = new FakeSubprocess(ctx, url)
      const fiber = await ctx.plugin(ModelRouterService, config({ enabled: false }))
      const router = ctx.get('subagentModelRouter')
      assert.ok(router)
      assert.equal(await router.classify('text'), undefined)
      assert.equal(fake.spawned.length, 0)
      fiber.dispose()
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  it('rejects an enabled config without a checkpoint directory', () => {
    const ctx = new Context()
    assert.throws(
      () => new ModelRouterService(ctx, config({ modelDir: '' })),
      /enabled requires a modelDir/,
    )
  })
})
