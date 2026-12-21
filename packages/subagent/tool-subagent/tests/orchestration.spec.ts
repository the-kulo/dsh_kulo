import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import { decideOrchestration, planFanout, type OrchestrationTask, type OrchestrationSignals } from '../src/orchestration.ts'
import type { AllowedModelRoute, ModelCapabilityTag } from '../src/model-selection.ts'

const task = (description: string, prompt: string): OrchestrationTask => ({ description, prompt })

const signals = (overrides: Partial<OrchestrationSignals> = {}): OrchestrationSignals => ({
  kind: 'code',
  units: 2,
  coupled: false,
  verifiable: true,
  maxAgents: 4,
  headroom: new Map([['poolA', 4], ['poolB', 4]]),
  ...overrides,
})

describe('planFanout', () => {
  const routes: readonly AllowedModelRoute[] = [
    { provider: 'p1', model: 'm1' },
    { provider: 'p2', model: 'm2' },
  ]
  const capabilities: readonly ModelCapabilityTag[] = [
    { provider: 'p1', model: 'm1', level: 3, natures: ['code'], inputModalities: ['text'], autoSelectable: true, pool: 'poolA' },
    { provider: 'p2', model: 'm2', level: 3, natures: ['code', 'research'], inputModalities: ['text'], autoSelectable: true, pool: 'poolB' },
  ]
  const headroom = new Map([['poolA', 1], ['poolB', 1]])

  it('keeps a single task single-agent', () => {
    const plan = planFanout([task('fix bug', 'fix the failing test')], ['code'], routes, capabilities, headroom, 4)
    assert.equal(plan.kind, 'single')
    assert.equal(plan.assignments.length, 1)
    assert.equal(plan.oversubscribed, false)
  })

  it('fans out independent tasks across pools', () => {
    const plan = planFanout([
      task('module a', 'implement module a'),
      task('module b', 'implement module b'),
    ], ['code', 'code'], routes, capabilities, headroom, 4)
    assert.equal(plan.kind, 'fan-out')
    assert.deepEqual(plan.assignments.map(assignment => assignment.pool), ['poolA', 'poolB'])
  })

  it('caps the planned children at maxAgents', () => {
    const plan = planFanout([
      task('a', 'implement a'), task('b', 'implement b'), task('c', 'implement c'),
    ], ['code', 'code', 'code'], routes, capabilities, new Map([['poolA', 3], ['poolB', 3]]), 2)
    assert.equal(plan.kind, 'fan-out')
    assert.equal(plan.assignments.length, 2)
  })

  it('flags oversubscription when the pools cannot carry the plan', () => {
    const plan = planFanout([
      task('a', 'implement a'), task('b', 'implement b'),
    ], ['code', 'code'], routes, capabilities, new Map([['poolA', 1], ['poolB', 0]]), 4)
    assert.equal(plan.oversubscribed, true)
    assert.equal(plan.assignments[1]?.oversubscribed, true)
  })

  it('matches each work nature to a tagged route', () => {
    const plan = planFanout([task('analyze', 'analyze the architecture')], ['research'], routes, capabilities, headroom, 4)
    assert.equal(plan.assignments[0]?.nature, 'research')
    assert.equal(plan.assignments[0]?.route.model, 'm2')
  })

  it('rejects an invalid ceiling or an unroutable nature', () => {
    assert.throws(() => planFanout([task('a', 'implement a')], ['code'], routes, capabilities, headroom, 0), /maxAgents/)
    assert.throws(
      () => planFanout([task('x', 'draw a picture')], ['simple'], routes, capabilities, headroom, 4),
      /automatic routing requires an allowed auto-selectable model serving the "simple" work nature/,
    )
  })
})

describe('decideOrchestration', () => {
  it('keeps a single code module single-agent', () => {
    assert.deepEqual(decideOrchestration(signals({ units: 1 })), { kind: 'single' })
  })

  it('fans out independent, verifiable code modules', () => {
    assert.deepEqual(decideOrchestration(signals({ units: 3 })), { kind: 'fan-out', agents: 3 })
  })

  it('keeps coupled or unverifiable code single-agent', () => {
    assert.deepEqual(decideOrchestration(signals({ units: 3, coupled: true })), { kind: 'single' })
    assert.deepEqual(decideOrchestration(signals({ units: 3, verifiable: false })), { kind: 'single' })
  })

  it('fans out tests and research even when coupled or unverifiable', () => {
    assert.deepEqual(decideOrchestration(signals({ kind: 'test', units: 3, coupled: true, verifiable: false })), { kind: 'fan-out', agents: 3 })
    assert.deepEqual(decideOrchestration(signals({ kind: 'research', units: 2, coupled: true })), { kind: 'fan-out', agents: 2 })
  })

  it('routes method discussion to the discussion room', () => {
    assert.deepEqual(decideOrchestration(signals({ kind: 'discussion', units: 3 })), { kind: 'discussion' })
  })

  it('bounds the child count by maxAgents and live pool capacity', () => {
    assert.deepEqual(decideOrchestration(signals({ units: 8, maxAgents: 3 })), { kind: 'fan-out', agents: 3 })
    assert.deepEqual(decideOrchestration(signals({ units: 8, headroom: new Map([['poolA', 2], ['poolB', 1]]) })), { kind: 'fan-out', agents: 3 })
    assert.deepEqual(decideOrchestration(signals({ units: 8, headroom: new Map([['poolA', 1]]) })), { kind: 'single' })
  })

  it('degrades to single when every declared pool is full', () => {
    assert.deepEqual(decideOrchestration(signals({ units: 3, headroom: new Map([['poolA', 0]]) })), { kind: 'single' })
  })

  it('rejects an invalid unit count or ceiling', () => {
    assert.throws(() => decideOrchestration(signals({ units: 0 })), /units/)
    assert.throws(() => decideOrchestration(signals({ maxAgents: 0 })), /maxAgents/)
  })
})
