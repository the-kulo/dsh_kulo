import { describe, expect, it } from 'vitest'
import type { AgentOptions } from '@deepseek-ai/dsh-agent'
import type { SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import { ModelGatewayConfig } from '@deepseek-ai/dsh-model-gateway'
import type { ModelGatewayPool } from '@deepseek-ai/dsh-model-gateway'
import { MockAdapter } from '../../../core/agent-loop/tests/mock-adapter.ts'
import { callSubagent, setup, text } from './harness.ts'

const PARENT: AgentOptions = { provider: 'alpha', model: 'parent-model' }
const TASK = { description: 'do work', prompt: 'do the work' }

function internalPool(overrides: Partial<ModelGatewayPool> = {}): ModelGatewayPool {
  return {
    id: 'lkl-internal',
    name: 'LKL internal',
    models: ['parent-model', 'child-model'],
    prefixes: [],
    sticky: true,
    ...overrides,
  }
}

describe('sticky gateway pool confinement for delegation', () => {
  it('inherits the parent route instead of automatic assignment', async () => {
    const seen: SubagentStartRequest[] = []
    const ctx = await setup(
      { provider: 'mock', withModelSelection: true, hostAutoSelect: true, parentAgentOptions: PARENT },
      { onStart: (request) => { seen.push(request) } },
    )
    await ctx.plugin(ModelGatewayConfig, { defaultPools: [internalPool()] })
    const result = await callSubagent(ctx, TASK)
    expect(result.isError).toBe(false)
    expect(seen).toHaveLength(1)
    expect(seen[0]?.agentOptions).toEqual({ provider: 'alpha', model: 'parent-model' })
  })

  it('runs automatic assignment when no pool binds the parent', async () => {
    const ctx = await setup(
      { provider: 'mock', withModelSelection: true, hostAutoSelect: true, parentAgentOptions: PARENT },
    )
    const result = await callSubagent(ctx, TASK)
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'SubagentError', code: 'MODEL_UNAVAILABLE' })
  })

  it('rejects an explicit child route outside the bound pool', async () => {
    const ctx = await setup(
      { provider: 'mock', withModelSelection: true, hostAutoSelect: true, parentAgentOptions: PARENT },
    )
    await ctx.plugin(ModelGatewayConfig, { defaultPools: [internalPool()] })
    const result = await callSubagent(ctx, { ...TASK, provider: 'alpha', model: 'other-model' })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'SubagentError', code: 'MODEL_ROUTE_NOT_ALLOWED' })
    expect(text(result)).toMatch(/outside the sticky pool "LKL internal"/)
  })

  it('accepts an explicit child route inside the bound pool', async () => {
    const seen: SubagentStartRequest[] = []
    const ctx = await setup(
      { provider: 'mock', withModelSelection: true, hostAutoSelect: true, parentAgentOptions: PARENT },
      { onStart: (request) => { seen.push(request) } },
    )
    ctx.llm.registerAdapter(['alpha'], new MockAdapter([]))
    await ctx.plugin(ModelGatewayConfig, { defaultPools: [internalPool()] })
    const result = await callSubagent(ctx, { ...TASK, provider: 'alpha', model: 'child-model' })
    expect(result.isError).toBe(false)
    expect(seen[0]?.agentOptions).toEqual({ provider: 'alpha', model: 'child-model' })
  })

  it('does not confine children when the claiming pool is not sticky', async () => {
    const ctx = await setup(
      { provider: 'mock', withModelSelection: true, hostAutoSelect: true, parentAgentOptions: PARENT },
    )
    await ctx.plugin(ModelGatewayConfig, { defaultPools: [internalPool({ sticky: false })] })
    const result = await callSubagent(ctx, TASK)
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'SubagentError', code: 'MODEL_UNAVAILABLE' })
  })

  it('ignores the pool table while the gateway is disabled', async () => {
    const ctx = await setup(
      { provider: 'mock', withModelSelection: true, hostAutoSelect: true, parentAgentOptions: PARENT },
    )
    await ctx.plugin(ModelGatewayConfig, { enabled: false, defaultPools: [internalPool()] })
    const result = await callSubagent(ctx, TASK)
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'SubagentError', code: 'MODEL_UNAVAILABLE' })
  })

  it('keeps the parent route over the settings default route when bound', async () => {
    const seen: SubagentStartRequest[] = []
    const ctx = await setup(
      {
        provider: 'mock',
        withModelSelection: true,
        hostAutoSelect: false,
        hostDefaultModel: { provider: 'alpha', model: 'configured-model' },
        parentAgentOptions: PARENT,
      },
      { onStart: (request) => { seen.push(request) } },
    )
    await ctx.plugin(ModelGatewayConfig, { defaultPools: [internalPool()] })
    const result = await callSubagent(ctx, TASK)
    expect(result.isError).toBe(false)
    expect(seen[0]?.agentOptions?.model).toBe('parent-model')
  })
})
