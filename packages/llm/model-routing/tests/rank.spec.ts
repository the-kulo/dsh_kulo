import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import { compareModelProfiles, rankModelProfiles } from '../src/rank.ts'
import type { ModelProfile } from '../src/types.ts'

const profile = (overrides: Partial<ModelProfile> & { provider: string, model: string }): ModelProfile => ({
  level: 3,
  inputModalities: ['text'],
  natures: [],
  ...overrides,
})

describe('compareModelProfiles', () => {
  it('ranks a higher intelligence level first', () => {
    const low = profile({ provider: 'p', model: 'low', level: 1 })
    const high = profile({ provider: 'p', model: 'high', level: 5 })
    assert.ok(compareModelProfiles(high, low) < 0)
    assert.ok(compareModelProfiles(low, high) > 0)
    assert.deepEqual(rankModelProfiles([low, high]).map(entry => entry.model), ['high', 'low'])
  })

  it('uses the work nature only inside one level', () => {
    const matched = profile({ provider: 'p', model: 'matched', level: 3, natures: ['code'] })
    const unmatched = profile({ provider: 'p', model: 'unmatched', level: 3, natures: ['research'] })
    assert.ok(compareModelProfiles(matched, unmatched, 'code') < 0)
    // Without a requested nature the two tie on the dimensions and fall to id order.
    assert.ok(compareModelProfiles(matched, unmatched) < 0)
    assert.ok(compareModelProfiles(unmatched, matched) > 0)
  })

  it('breaks a level and nature tie by speed then price', () => {
    const fastCheap = profile({ provider: 'p', model: 'a', level: 3, speed: 'fast', cost: 'low' })
    const fastPricey = profile({ provider: 'p', model: 'b', level: 3, speed: 'fast', cost: 'high' })
    const slow = profile({ provider: 'p', model: 'c', level: 3, speed: 'slow', cost: 'free' })
    const order = rankModelProfiles([slow, fastPricey, fastCheap]).map(entry => entry.model)
    assert.deepEqual(order, ['a', 'b', 'c'])
  })

  it('sorts undeclared cost and speed after every declared tier', () => {
    const declared = profile({ provider: 'p', model: 'declared', level: 3, cost: 'high', speed: 'slow' })
    const undeclared = profile({ provider: 'p', model: 'undeclared', level: 3 })
    assert.ok(compareModelProfiles(declared, undeclared) < 0)
  })

  it('falls back to provider/model id and keeps an empty input empty', () => {
    const beta = profile({ provider: 'alpha', model: 'b', level: 3 })
    const alpha = profile({ provider: 'alpha', model: 'a', level: 3 })
    assert.ok(compareModelProfiles(alpha, beta) < 0)
    assert.deepEqual(rankModelProfiles([]), [])
  })
})
