import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import {
  ModelPoolTracker,
  assertModelPoolLimits,
  modelPoolHeadroom,
} from '../src/model-pool.ts'

describe('ModelPoolTracker', () => {
  const limits = [
    { id: 'poolA', maxConcurrent: 2 },
    { id: 'poolB', maxConcurrent: 1 },
  ]

  it('reports declared headroom and zero for undeclared pools', () => {
    const tracker = new ModelPoolTracker(limits)
    assert.equal(tracker.headroomOf('poolA'), 2)
    assert.equal(tracker.headroomOf('poolB'), 1)
    assert.equal(tracker.headroomOf('nope'), 0)
    assert.equal(tracker.statusOf('nope'), undefined)
  })

  it('reserves up to the ceiling and rejects the rest', () => {
    const tracker = new ModelPoolTracker(limits)
    assert.equal(tracker.acquire('poolA'), true)
    assert.equal(tracker.acquire('poolA'), true)
    assert.equal(tracker.acquire('poolA'), false)
    assert.equal(tracker.headroomOf('poolA'), 0)
    assert.equal(tracker.acquire('nope'), false)
  })

  it('returns slots on release', () => {
    const tracker = new ModelPoolTracker(limits)
    assert.equal(tracker.acquire('poolB'), true)
    assert.equal(tracker.acquire('poolB'), false)
    tracker.release('poolB')
    assert.equal(tracker.acquire('poolB'), true)
    tracker.release('poolB')
    tracker.release('poolB')
    assert.equal(tracker.statusOf('poolB')?.active, 0)
  })

  it('snapshots detached status and projects headroom', () => {
    const tracker = new ModelPoolTracker(limits)
    tracker.acquire('poolA')
    const snapshot = tracker.snapshot()
    assert.deepEqual(snapshot.get('poolA'), { id: 'poolA', maxConcurrent: 2, active: 1, headroom: 1 })
    assert.deepEqual(modelPoolHeadroom(snapshot), new Map([['poolA', 1], ['poolB', 1]]))
    tracker.release('poolA')
    assert.equal(snapshot.get('poolA')?.active, 1)
  })
})

describe('assertModelPoolLimits', () => {
  it('accepts a valid limit list', () => {
    assert.doesNotThrow(() => assertModelPoolLimits([{ id: 'a', maxConcurrent: 1 }]))
  })

  it('rejects malformed limits and duplicate pools', () => {
    assert.throws(() => assertModelPoolLimits('nope'), /array/)
    assert.throws(() => assertModelPoolLimits([{ id: '', maxConcurrent: 1 }]), /non-empty id/)
    assert.throws(() => assertModelPoolLimits([{ id: 'a', maxConcurrent: 0 }]), /positive integer/)
    assert.throws(() => assertModelPoolLimits([{ id: 'a', maxConcurrent: 1 }, { id: 'a', maxConcurrent: 2 }]), /repeat pool/)
  })
})
