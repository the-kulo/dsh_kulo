/**
 * Deterministic integration tests for the Session Chain service: automatic
 * advancement, retry, blocking, parallel readiness, and ask advancement.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type {
  SubagentCapabilities,
  SubagentProvider,
  SubagentResult,
  SubagentRun,
  SubagentStartRequest,
  SubagentStopReason,
} from '@deepseek-ai/dsh-subagent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { mountWorkingDirectoryFixture } from '../../subagent/tests/working-directory-fixture.ts'
import SessionChainService from '../src/index.ts'

/** One scripted provider start recorded for assertions. */
interface RecordedStart {
  readonly prompt: string
}

/** Outcome requested for one start. */
interface ScriptedOutcome {
  readonly stopReason?: SubagentStopReason
  readonly diagnostic?: string
  readonly output?: string
}

/** Provider that resolves each start from a scripted function of the prompt and start order. */
class ScriptedChainProvider implements SubagentProvider {
  readonly name: string
  readonly capabilities: SubagentCapabilities = {
    agentOptions: true,
    agentPreset: false,
    outputSchema: false,
    depthLimit: true,
  }
  readonly inheritsParentContext = false
  readonly starts: RecordedStart[] = []

  constructor(
    name: string,
    private readonly decide: (prompt: string, start: number) => ScriptedOutcome,
  ) {
    this.name = name
  }

  async start(request: SubagentStartRequest): Promise<SubagentRun> {
    const prompt = request.prompt
      .filter((block): block is Extract<typeof block, { type: 'text' }> => block.type === 'text')
      .map(block => block.text)
      .join('\n')
    const index = this.starts.length
    this.starts.push({ prompt })
    const outcome = this.decide(prompt, index)
    const stopReason = outcome.stopReason ?? 'completed'
    const output = [{ type: 'text' as const, text: outcome.output ?? `done: ${prompt}` }]
    const result: SubagentResult = {
      output,
      stopReason,
      ...outcome.diagnostic === undefined ? {} : { diagnostic: outcome.diagnostic },
    }
    return {
      id: brandString<SessionId>(`chain-provider:${this.name}:${index}`),
      result: Promise.resolve(result),
      dispose: () => Promise.resolve(),
    }
  }
}

const roots: string[] = []
const contexts: Context[] = []
let counter = 0

afterEach(async () => {
  vi.useRealTimers()
  for (const ctx of contexts.splice(0).reverse()) await ctx.fiber.dispose()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Mount the real AgentLoop, subagent runtime, persistence, chain service, and one scripted provider. */
async function setup(
  provider: ScriptedChainProvider,
  config: ConstructorParameters<typeof SessionChainService>[1] = {},
) {
  const ctx = new Context()
  contexts.push(ctx)
  await mountAgentLoopTestDependencies(ctx)
  await mountWorkingDirectoryFixture(ctx)
  const storageRoot = mkdtempSync(join(tmpdir(), 'dsh-chain-'))
  roots.push(storageRoot)
  await ctx.plugin(JsonlSessionPersistence, { root: storageRoot })
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin({
    name: 'chain-scripted-provider',
    inject: ['subagents'],
    apply(pluginCtx: Context): void {
      pluginCtx.subagents.registerProvider(provider)
    },
  })
  const chainFiber = ctx.plugin(SessionChainService, { provider: provider.name, ...config })
  await chainFiber.await()
  for (const dependency of ['agents', 'sessions', 'subagents', 'sessionProjections']) {
    if (ctx.get(dependency) === undefined) throw new Error(`missing dependency ${dependency}`)
  }
  if (ctx.get('sessionChains') === undefined) throw new Error('sessionChains did not activate')
  ctx.llm.registerAdapter(['mock'], new MockAdapter([
    textResponse('ack'),
    textResponse('ack'),
    textResponse('ack'),
    textResponse('ack'),
  ]))
  const lead = await ctx.agentLoop.create(brandString<SessionId>(`chain-lead-${++counter}`), {
    provider: 'mock',
    model: 'mock',
  })
  return { ctx, lead, provider }
}

/** One Session-like reader with the events the test inspects. */
interface EventSource {
  readonly session: { readEvents(): Promise<readonly { type: string; data: unknown }[]> }
}

/** Count the manager's chain-signal messages in the durable log. */
async function signalCount(lead: EventSource): Promise<number> {
  const events = await lead.session.readEvents()
  return events.filter((event) => {
    if (event.type !== 'user/message') return false
    const data = event.data as { readonly source?: { readonly kind?: string } }
    return data.source?.kind === 'chain-signal'
  }).length
}

describe('Session Chain service', () => {
  it('advances a linear chain automatically and signals only at completion', async () => {
    const provider = new ScriptedChainProvider('chain-provider', () => ({ output: 'ok' }))
    const { ctx, lead } = await setup(provider)
    const created = await ctx.sessionChains.create(lead, {
      title: 'ascension',
      tasks: [
        { id: 'a8', prompt: 'play ascension 8' },
        { id: 'a9', prompt: 'play ascension 9 with {{handoff}}', dependsOn: ['a8'] },
        { id: 'a10', prompt: 'play ascension 10', dependsOn: ['a9'] },
      ],
    })
    expect(created.status).toBe('active')
    await vi.waitFor(
      () => { expect(ctx.sessionChains.status(lead).status).toBe('completed') },
      { timeout: 5_000 },
    )
    expect(provider.starts).toHaveLength(3)
    expect(provider.starts[1]?.prompt).toContain('ascension 9')
    expect(provider.starts[1]?.prompt).toContain('a8')
    await vi.waitFor(async () => {
      expect(await signalCount(lead)).toBe(1)
    }, { timeout: 5_000 })
  })

  it('retries a failing task up to the configured count, then blocks and wakes the manager', async () => {
    const provider = new ScriptedChainProvider('chain-provider', () => ({
      stopReason: 'error',
      diagnostic: 'the run died',
    }))
    const { ctx, lead } = await setup(provider, { maxRetries: 2 })
    await ctx.sessionChains.create(lead, {
      title: 'fragile',
      tasks: [{ id: 'a', prompt: 'do the thing' }],
    })
    await vi.waitFor(() => {
      expect(ctx.sessionChains.status(lead).status).toBe('blocked')
    }, { timeout: 5_000 })
    expect(provider.starts).toHaveLength(3)
    const view = ctx.sessionChains.status(lead)
    expect(view.tasks[0]?.attempt).toBe(3)
    expect(view.tasks[0]?.failure?.diagnostic).toBe('the run died')
    await vi.waitFor(async () => {
      expect(await signalCount(lead)).toBe(1)
    }, { timeout: 5_000 })
  })

  it('resumes a blocked chain when the manager retries the failed task', async () => {
    let fail = true
    const provider = new ScriptedChainProvider('chain-provider', () => (
      fail ? { stopReason: 'error', diagnostic: 'transient' } : { output: 'ok' }
    ))
    const { ctx, lead } = await setup(provider, { maxRetries: 0 })
    await ctx.sessionChains.create(lead, {
      title: 'retry',
      tasks: [{ id: 'a', prompt: 'do the thing' }],
    })
    await vi.waitFor(() => {
      expect(ctx.sessionChains.status(lead).status).toBe('blocked')
    }, { timeout: 5_000 })
    fail = false
    const resumed = await ctx.sessionChains.decide(lead, { decision: 'retry', taskId: 'a' })
    expect(resumed.status).toBe('active')
    await vi.waitFor(() => {
      expect(ctx.sessionChains.status(lead).status).toBe('completed')
    }, { timeout: 5_000 })
    expect(provider.starts).toHaveLength(2)
  })

  it('starts parallel tasks together and joins them at a dependent task', async () => {
    const provider = new ScriptedChainProvider('chain-provider', () => ({ output: 'ok' }))
    const { ctx, lead } = await setup(provider)
    await ctx.sessionChains.create(lead, {
      title: 'parallel',
      tasks: [
        { id: 'left', prompt: 'left branch' },
        { id: 'right', prompt: 'right branch' },
        { id: 'join', prompt: 'join {{handoff}}', dependsOn: ['left', 'right'] },
      ],
    })
    await vi.waitFor(() => {
      expect(ctx.sessionChains.status(lead).status).toBe('completed')
    }, { timeout: 5_000 })
    expect(provider.starts).toHaveLength(3)
    const join = provider.starts.find(start => start.prompt.includes('join'))
    expect(join?.prompt).toContain('left')
    expect(join?.prompt).toContain('right')
  })

  it('wakes the manager for an ask task instead of advancing it silently', async () => {
    const provider = new ScriptedChainProvider('chain-provider', () => ({ output: 'ok' }))
    const { ctx, lead } = await setup(provider)
    await ctx.sessionChains.create(lead, {
      title: 'ask',
      tasks: [
        { id: 'a', prompt: 'first', advance: 'ask' },
        { id: 'b', prompt: 'second', dependsOn: ['a'] },
      ],
    })
    await vi.waitFor(() => {
      expect(ctx.sessionChains.status(lead).tasks[0]?.status).toBe('succeeded')
    }, { timeout: 5_000 })
    expect(provider.starts).toHaveLength(1)
    await vi.waitFor(async () => {
      expect(await signalCount(lead)).toBe(1)
    }, { timeout: 5_000 })
    await ctx.sessionChains.decide(lead, { decision: 'advance' })
    await vi.waitFor(() => {
      expect(ctx.sessionChains.status(lead).status).toBe('completed')
    }, { timeout: 5_000 })
    expect(provider.starts).toHaveLength(2)
  })
})
