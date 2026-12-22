import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import LlmRuntime, { createUserMessage, LlmAdapter, LlmError, resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, ResolvedRetryPolicy, RetryPolicyConfig, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import * as retry from '@deepseek-ai/dsh-llm-retry'
import type { ModelGatewaySettings } from '@deepseek-ai/dsh-model-gateway'
import * as gateway from '../src/index.ts'

/** Adapter whose every request fails with the switchable 429 quota failure. */
class QuotaAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  private retryPolicies: Readonly<Record<string, ResolvedRetryPolicy | undefined>> = {}

  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    throw new LlmError('weekly quota exceeded', 'RATE_LIMIT', { status: 429 })
  }

  configureRetryPolicies(policies: Readonly<Record<string, RetryPolicyConfig | undefined>>): void {
    this.retryPolicies = Object.fromEntries(Object.entries(policies).map(([provider, policy]) => [
      provider,
      policy === undefined ? undefined : resolveRetryPolicy(policy, `verify ${provider} retryPolicy`),
    ]))
  }

  override providerRetryPolicy(provider: string): ResolvedRetryPolicy | undefined {
    return this.retryPolicies[provider]
  }
}

const SETTINGS: ModelGatewaySettings = {
  enabled: true,
  routing: [
    { zone: 'workspace', provider: 'mock', model: 'hop1' },
    { zone: 'workspace', provider: 'mock', model: 'hop2' },
  ],
  profiles: [],
  pools: [],
}

describe('model-gateway-failover relay', () => {
  it('advances to the next route after the retry budget is spent', async () => {
    const ctx = new Context()
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(SessionStore)
    await ctx.plugin(PersistedSessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    await ctx.plugin(AgentRegistry)

    const adapter = new QuotaAdapter()
    adapter.configureRetryPolicies({
      mock: {
        mode: 'normal', maxRetries: 1, retryableCodes: ['RATE_LIMIT'],
        backoff: { initialDelayMs: 1, maxDelayMs: 2, jitterRatio: 0 },
      },
    })
    ctx.llm.registerAdapter(['mock'], adapter)
    ctx.provide('modelGatewaySettings', { current: () => SETTINGS })

    await ctx.plugin(Object.assign(async (inner: Context) => { await retry.apply(inner, {}) }, { inject: retry.inject }))
    await ctx.plugin(Object.assign((inner: Context) => { gateway.apply(inner, {}) }, { inject: gateway.inject }))
    await ctx.plugin(AgentLoop, {})

    const agent = await ctx.agentLoop.create(brandString<SessionId>('verify-failover'), {
      provider: 'mock', model: 'hop1',
    })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await agent.whenIdle()

    expect(adapter.requests.map(request => request.model)).toEqual(['hop1', 'hop1', 'hop2'])
    expect(agent.model.current()).toEqual({ provider: 'mock', model: 'hop2' })
    await ctx.fiber.dispose()
  })
})
