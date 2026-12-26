/** Model-facing chain tool wiring: create, read, and decide through the real tool pipeline. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { SubagentProvider, SubagentResult, SubagentRun, SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import { mountWorkingDirectoryFixture } from '../../subagent/tests/working-directory-fixture.ts'
import SessionChainService from '../../session-chain/src/index.ts'
import * as ToolSessionChain from '../src/index.ts'

/** Provider whose every child completes with a short text. */
class SuccessProvider implements SubagentProvider {
  readonly name = 'chain-tool-provider'
  readonly capabilities = { agentOptions: true, agentPreset: false, outputSchema: false, depthLimit: true }
  readonly inheritsParentContext = false
  private started = 0

  async start(_request: SubagentStartRequest): Promise<SubagentRun> {
    const index = ++this.started
    const result: SubagentResult = {
      output: [{ type: 'text' as const, text: `done ${index}` }],
      stopReason: 'completed',
    }
    return {
      id: brandString<SessionId>(`chain-tool-provider:${index}`),
      result: Promise.resolve(result),
      dispose: () => Promise.resolve(),
    }
  }
}

const roots: string[] = []
const contexts: Context[] = []
let counter = 0

afterEach(async () => {
  for (const ctx of contexts.splice(0).reverse()) await ctx.fiber.dispose()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

async function setup() {
  const ctx = new Context()
  contexts.push(ctx)
  await mountAgentLoopTestDependencies(ctx)
  await mountWorkingDirectoryFixture(ctx)
  const root = mkdtempSync(join(tmpdir(), 'dsh-chain-tool-'))
  roots.push(root)
  await ctx.plugin(JsonlSessionPersistence, { root })
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(SubagentRuntime)
  const provider = new SuccessProvider()
  await ctx.plugin({
    name: 'chain-tool-provider',
    inject: ['subagents'],
    apply(pluginCtx: Context): void {
      pluginCtx.subagents.registerProvider(provider)
    },
  })
  await ctx.plugin(SessionChainService, { provider: provider.name })
  await ctx.plugin(ToolSessionChain)
  ctx.llm.registerAdapter(['mock'], new MockAdapter([
    textResponse('ack'),
    textResponse('ack'),
  ]))
  const lead = await ctx.agentLoop.create(brandString<SessionId>(`chain-tool-lead-${++counter}`), {
    provider: 'mock',
    model: 'mock',
  })
  return { ctx, lead }
}

/** Join text blocks of one rendered tool result. */
function text(result: { readonly content: readonly { readonly type: string; readonly text?: string }[] }): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text).join('')
}

describe('Session Chain tools', () => {
  it('creates a chain through the real tool pipeline and completes it', async () => {
    const { ctx, lead } = await setup()
    const result = await executeToolFixture(ctx, {
      signal: new AbortController().signal,
      callId: brandString<ToolCallId>('chain-create-call'),
      name: 'chain_create',
      arguments: {
        title: 'levels',
        tasks: [
          { id: 'a8', prompt: 'play 8' },
          { id: 'a9', prompt: 'play 9', dependsOn: ['a8'] },
        ],
      },
      agent: lead,
    })
    expect(result.isError).not.toBe(true)
    expect(text(result)).toContain('chain')
    await vi.waitFor(() => {
      expect(ctx.sessionChains.status(lead).status).toBe('completed')
    }, { timeout: 5_000 })
  })

  it('reads the chain through chain_status', async () => {
    const { ctx, lead } = await setup()
    await ctx.sessionChains.create(lead, {
      title: 'read',
      tasks: [{ id: 'only', prompt: 'only task' }],
    })
    await vi.waitFor(() => {
      expect(ctx.sessionChains.status(lead).status).toBe('completed')
    }, { timeout: 5_000 })
    const result = await executeToolFixture(ctx, {
      signal: new AbortController().signal,
      callId: brandString<ToolCallId>('chain-status-call'),
      name: 'chain_status',
      arguments: {},
      agent: lead,
    })
    expect(result.isError).not.toBe(true)
    expect(text(result)).toContain('completed')
  })
})
