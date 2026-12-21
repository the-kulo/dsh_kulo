import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import { poolById, poolContains, resolveModelPool } from '../src/pools.ts'
import type { ModelGatewayPool } from '../src/types.ts'

const pool = (overrides: Partial<ModelGatewayPool> & { id: string }): ModelGatewayPool => ({
  name: overrides.id,
  models: [],
  prefixes: [],
  sticky: false,
  ...overrides,
})

const POOLS: readonly ModelGatewayPool[] = [
  pool({ id: 'lkl-internal', models: ['LKL-GLM-5.3'], sticky: true, dailyQuota: 200_000_000 }),
  pool({ id: 'tc-kimi', models: ['TC-kimi-k3'] }),
  pool({ id: 'lkl-other', prefixes: ['LKL-'] }),
]

describe('poolContains', () => {
  it('claims exact members and prefix matches', () => {
    assert.equal(poolContains(POOLS[0]!, 'LKL-GLM-5.3'), true)
    assert.equal(poolContains(POOLS[2]!, 'LKL-Qwen4-35B-A3B'), true)
    assert.equal(poolContains(POOLS[0]!, 'LKL-Qwen4-35B-A3B'), false)
  })

  it('does not claim unrelated models', () => {
    assert.equal(poolContains(POOLS[1]!, 'deepseek-v4-pro'), false)
  })
})

describe('resolveModelPool', () => {
  it('prefers an exact member over a later prefix pool', () => {
    // LKL-GLM-5.3 is an exact member of the first pool and also matches the
    // last pool's prefix; table order gives the exact pool the claim.
    assert.equal(resolveModelPool(POOLS, 'LKL-GLM-5.3')?.id, 'lkl-internal')
  })

  it('falls through to the prefix pool for non-member models', () => {
    assert.equal(resolveModelPool(POOLS, 'LKL-Qwen4-35B-A3B')?.id, 'lkl-other')
  })

  it('returns undefined when no pool claims the model', () => {
    assert.equal(resolveModelPool(POOLS, 'deepseek-v4-pro'), undefined)
  })

  it('scans pools in table order so the first claimant wins', () => {
    const overlapping: readonly ModelGatewayPool[] = [
      pool({ id: 'second', prefixes: ['M-'] }),
      pool({ id: 'first', models: ['M-x'] }),
    ]
    // The second pool claims every M- model first, so M-x lands in 'second'.
    assert.equal(resolveModelPool(overlapping, 'M-x')?.id, 'second')
  })
})

describe('poolById', () => {
  it('finds one pool by its stable id', () => {
    assert.equal(poolById(POOLS, 'tc-kimi')?.name, 'tc-kimi')
    assert.equal(poolById(POOLS, 'absent'), undefined)
  })
})
