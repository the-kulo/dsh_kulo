import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import { decideStickyStep, eligibleRoutes, PoolQuotaLedger, dayKey, usageTokens } from '../src/policy.ts'
import type { CandidateRoute } from '../src/policy.ts'
import type { ModelGatewayPool } from '@deepseek-ai/dsh-model-gateway'

const pool = (overrides: Partial<ModelGatewayPool> & { id: string }): ModelGatewayPool => ({
  name: overrides.id,
  models: [],
  prefixes: [],
  sticky: false,
  ...overrides,
})

const STICKY = pool({ id: 'sticky', models: ['in-pool-a', 'in-pool-b'], sticky: true })
const FREE = pool({ id: 'free', models: ['free-a'], sticky: false })
const POOLS: readonly ModelGatewayPool[] = [STICKY, FREE]

const route = (model: string): CandidateRoute => ({ provider: 'p', model })

describe('dayKey', () => {
  it('buckets by the local calendar day', () => {
    assert.equal(dayKey(new Date(2026, 11, 21, 23, 59)), '2026-12-21')
    assert.equal(dayKey(new Date(2027, 0, 1, 0, 0)), '2027-01-01')
  })
})

describe('usageTokens', () => {
  it('charges the provider total when present', () => {
    assert.equal(usageTokens({ inputTokens: 10, outputTokens: 4, totalTokens: 99 }), 99)
  })

  it('sums the disjoint parts otherwise', () => {
    assert.equal(usageTokens({ inputTokens: 10, outputTokens: 4, cacheReadTokens: 2, cacheWriteTokens: 1 }), 17)
  })
})

describe('PoolQuotaLedger', () => {
  it('counts tokens per pool and day', () => {
    const ledger = new PoolQuotaLedger()
    const day = new Date(2026, 11, 21, 10, 0)
    ledger.record('sticky', 100, day)
    ledger.record('sticky', 50, day)
    ledger.record('free', 10, day)
    assert.equal(ledger.used('sticky', day), 150)
    assert.equal(ledger.used('free', day), 10)
    assert.equal(ledger.used('absent', day), 0)
  })

  it('resets when the local day rolls over', () => {
    const ledger = new PoolQuotaLedger()
    const day = new Date(2026, 11, 21, 10, 0)
    ledger.record('sticky', 100, day)
    assert.equal(ledger.used('sticky', new Date(2026, 11, 22, 0, 0)), 0)
  })

  it('reports exhaustion at the daily quota', () => {
    const ledger = new PoolQuotaLedger()
    const day = new Date(2026, 11, 21, 10, 0)
    const quota = pool({ id: 'quota', dailyQuota: 100 })
    ledger.record('quota', 99, day)
    assert.equal(ledger.exhausted(quota, day), false)
    ledger.record('quota', 1, day)
    assert.equal(ledger.exhausted(quota, day), true)
  })

  it('treats a pool without a quota as unlimited', () => {
    const ledger = new PoolQuotaLedger()
    const day = new Date(2026, 11, 21, 10, 0)
    ledger.record('free', 1_000_000, day)
    assert.equal(ledger.exhausted(FREE, day), false)
  })
})

describe('decideStickyStep', () => {
  const chain: readonly CandidateRoute[] = [route('in-pool-b'), route('free-a'), route('other')]

  it('binds an unbound session whose selection sits in a sticky pool', () => {
    const outcome = decideStickyStep(POOLS, undefined, { provider: 'p', model: 'in-pool-a' }, chain)
    assert.equal(outcome.formBinding, 'sticky')
    assert.equal(outcome.redirect, undefined)
  })

  it('does not bind on a non-sticky or unclaimed selection', () => {
    assert.equal(decideStickyStep(POOLS, undefined, { provider: 'p', model: 'free-a' }, chain).formBinding, undefined)
    assert.equal(decideStickyStep(POOLS, undefined, { provider: 'p', model: 'other' }, chain).formBinding, undefined)
  })

  it('keeps a bound session whose selection stays in the pool', () => {
    const outcome = decideStickyStep(POOLS, STICKY, { provider: 'p', model: 'in-pool-b' }, chain)
    assert.equal(outcome.formBinding, undefined)
    assert.equal(outcome.redirect, undefined)
  })

  it('redirects a drifting bound session to the first in-pool chain route', () => {
    const outcome = decideStickyStep(POOLS, STICKY, { provider: 'p', model: 'free-a' }, chain)
    assert.equal(outcome.formBinding, undefined)
    assert.deepEqual(outcome.redirect, route('in-pool-b'))
  })

  it('keeps the selection when the chain has no in-pool route', () => {
    const outcome = decideStickyStep(POOLS, STICKY, { provider: 'p', model: 'free-a' }, [route('free-a')])
    assert.equal(outcome.redirect, undefined)
  })
})

describe('eligibleRoutes', () => {
  const chain: readonly CandidateRoute[] = [route('in-pool-a'), route('free-a'), route('unclaimed')]
  const now = new Date(2026, 11, 21, 10, 0)

  it('drops exhausted pools from an unbound chain', () => {
    const ledger = new PoolQuotaLedger()
    ledger.record('free', 100, now)
    const exhausted = pool({ id: 'free', models: ['free-a'], sticky: false, dailyQuota: 100 })
    assert.deepEqual(
      eligibleRoutes(chain, [STICKY, exhausted], ledger, now, undefined),
      [route('in-pool-a'), route('unclaimed')],
    )
  })

  it('keeps unbound routes of pools without a quota', () => {
    const ledger = new PoolQuotaLedger()
    assert.deepEqual(eligibleRoutes(chain, POOLS, ledger, now, undefined), chain)
  })

  it('keeps only the bound pool for a sticky session', () => {
    assert.deepEqual(
      eligibleRoutes(chain, POOLS, new PoolQuotaLedger(), now, STICKY),
      [route('in-pool-a')],
    )
  })

  it('keeps the bound pool even when its quota is exhausted', () => {
    const ledger = new PoolQuotaLedger()
    ledger.record('sticky', 500, now)
    const drained = pool({ id: 'sticky', models: ['in-pool-a', 'in-pool-b'], sticky: true, dailyQuota: 100 })
    assert.deepEqual(eligibleRoutes(chain, [drained], ledger, now, drained), [route('in-pool-a')])
  })
})
