import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import {
  assertModelCapabilities,
  compareModelCapabilities,
  modelPoolOf,
  modelPoolForRoute,
  selectModelForNature,
  selectModelForTask,
  selectModelsForFanout,
  selectModelsForNature,
  taskCategoryToNature,
  classifyDelegationTask,
  type AllowedModelRoute,
  type ModelCapabilityTag,
  type TaskClassifier,
} from '../src/model-selection.ts'

const route = (provider: string, model: string): AllowedModelRoute => ({ provider, model })
const capability = (
  entry: Partial<ModelCapabilityTag> & { provider: string, model: string },
): ModelCapabilityTag => ({
  level: 3,
  natures: [],
  autoSelectable: true,
  inputModalities: ['text'],
  ...entry,
})

describe('selectModelForTask', () => {
  it('keeps the historical provider/model id order when no metadata is declared', () => {
    const routes = [route('beta', 'b'), route('alpha', 'z'), route('alpha', 'a')]
    const capabilities: ModelCapabilityTag[] = [
      capability({ provider: 'beta', model: 'b', natures: ['code'], autoSelectable: true }),
      capability({ provider: 'alpha', model: 'z', natures: ['code'], autoSelectable: true }),
      capability({ provider: 'alpha', model: 'a', natures: ['code'], autoSelectable: true }),
    ]
    assert.deepEqual(selectModelForTask('code', routes, capabilities), route('alpha', 'a'))
  })

  it('ranks a higher intelligence level before any other dimension', () => {
    const routes = [route('p', 'weak-fast'), route('p', 'strong-slow')]
    const capabilities: ModelCapabilityTag[] = [
      capability({ provider: 'p', model: 'weak-fast', natures: ['code'], autoSelectable: true, level: 1, speed: 'fast', cost: 'free' }),
      capability({ provider: 'p', model: 'strong-slow', natures: ['code'], autoSelectable: true, level: 5, speed: 'slow', cost: 'high' }),
    ]
    assert.deepEqual(selectModelForTask('code', routes, capabilities), route('p', 'strong-slow'))
  })

  it('prefers higher priority over cost and speed', () => {
    const routes = [route('p', 'cheap'), route('p', 'expensive')]
    const capabilities: ModelCapabilityTag[] = [
      capability({ provider: 'p', model: 'cheap', natures: ['code'], autoSelectable: true, cost: 'free', speed: 'fast' }),
      capability({ provider: 'p', model: 'expensive', natures: ['code'], autoSelectable: true, priority: 1, cost: 'high', speed: 'slow' }),
    ]
    assert.deepEqual(selectModelForTask('code', routes, capabilities), route('p', 'expensive'))
  })

  it('breaks priority ties by speed, then by cost', () => {
    const routes = [route('p', 'pricier'), route('p', 'cheaper'), route('p', 'slow'), route('p', 'fast')]
    const capabilities: ModelCapabilityTag[] = [
      capability({ provider: 'p', model: 'slow', natures: ['code'], autoSelectable: true, cost: 'low', speed: 'slow' }),
      capability({ provider: 'p', model: 'pricier', natures: ['code'], autoSelectable: true, cost: 'high', speed: 'fast' }),
      capability({ provider: 'p', model: 'cheaper', natures: ['code'], autoSelectable: true, cost: 'low', speed: 'balanced' }),
    ]
    // Speed is the first tie-break inside one level, so the fast route wins even
    // though the balanced one is cheaper.
    assert.deepEqual(selectModelForTask('code', routes, capabilities), route('p', 'pricier'))
    assert.deepEqual(
      selectModelForTask('code', routes, [
        capability({ provider: 'p', model: 'slow', natures: ['code'], autoSelectable: true, cost: 'low', speed: 'slow' }),
        capability({ provider: 'p', model: 'cheaper', natures: ['code'], autoSelectable: true, cost: 'low', speed: 'fast' }),
      ]),
      route('p', 'cheaper'),
    )
  })

  it('sorts undeclared cost and speed after every declared tier', () => {
    const routes = [route('p', 'undeclared'), route('p', 'declared')]
    const capabilities: ModelCapabilityTag[] = [
      capability({ provider: 'p', model: 'undeclared', natures: ['code'], autoSelectable: true }),
      capability({ provider: 'p', model: 'declared', natures: ['code'], autoSelectable: true, cost: 'high', speed: 'slow' }),
    ]
    assert.deepEqual(selectModelForTask('code', routes, capabilities), route('p', 'declared'))
  })

  it('never falls back to another work nature', () => {
    const routes = [route('p', 'simple-only')]
    const capabilities: ModelCapabilityTag[] = [
      capability({ provider: 'p', model: 'simple-only', natures: ['simple'], autoSelectable: true }),
    ]
    assert.throws(
      () => selectModelForTask('code', routes, capabilities),
      /automatic code subagent routing requires an allowed auto-selectable model serving the "code" work nature/,
    )
  })

  it('matches each task category to its work nature', () => {
    const routes = [route('p', 'code-model'), route('p', 'research-model')]
    const capabilities: ModelCapabilityTag[] = [
      capability({ provider: 'p', model: 'code-model', natures: ['code'], autoSelectable: true }),
      capability({ provider: 'p', model: 'research-model', natures: ['research'], autoSelectable: true }),
    ]
    assert.deepEqual(selectModelForTask('code', routes, capabilities), route('p', 'code-model'))
    assert.deepEqual(selectModelForTask('reasoning', routes, capabilities), route('p', 'research-model'))
  })

  it('routes sensitive tasks only to LKL-GLM-5.2-FP8', () => {
    const routes = [route('p', 'other'), route('p', 'LKL-GLM-5.2-FP8')]
    const capabilities: ModelCapabilityTag[] = [
      capability({ provider: 'p', model: 'other', natures: ['research'], autoSelectable: true, priority: 100 }),
      capability({ provider: 'p', model: 'LKL-GLM-5.2-FP8', natures: [], autoSelectable: true }),
    ]
    assert.deepEqual(selectModelForTask('sensitive', routes, capabilities), route('p', 'LKL-GLM-5.2-FP8'))
    assert.throws(
      () => selectModelForTask('sensitive', routes, capabilities.filter(entry => entry.model !== 'LKL-GLM-5.2-FP8')),
      /sensitive subagent tasks require "LKL-GLM-5\.2-FP8"/,
    )
  })

  it('skips routes that are not allowed or not auto-selectable and the unavailable endpoint', () => {
    const routes = [route('p', 'allowed')]
    const capabilities: ModelCapabilityTag[] = [
      capability({ provider: 'p', model: 'not-allowed', natures: ['simple'], autoSelectable: true, priority: 100 }),
      capability({ provider: 'p', model: 'TC-gpt-5.3-codex', natures: ['simple'], autoSelectable: true, priority: 100 }),
      capability({ provider: 'p', model: 'allowed', natures: ['simple'], autoSelectable: false }),
    ]
    assert.throws(
      () => selectModelForTask('simple', routes, capabilities),
      /automatic simple subagent routing requires an allowed auto-selectable model serving the "simple" work nature/,
    )
  })
})

describe('compareModelCapabilities', () => {
  it('treats an omitted priority as 0', () => {
    const negative = capability({ provider: 'p', model: 'n', natures: [], autoSelectable: true, priority: -1 })
    const plain = capability({ provider: 'p', model: 'p', natures: [], autoSelectable: true })
    assert.ok(compareModelCapabilities(plain, negative) < 0)
  })
})

describe('assertModelCapabilities', () => {
  const valid = capability({ provider: 'p', model: 'm', natures: ['code'], autoSelectable: true })

  it('accepts declared priority, cost, and speed', () => {
    assert.doesNotThrow(() => assertModelCapabilities([
      { ...valid, priority: -2, cost: 'high', speed: 'slow' },
    ]))
  })

  it('rejects a non-integer or NaN priority', () => {
    assert.throws(() => assertModelCapabilities([{ ...valid, priority: Number.NaN }]), /priority/)
    assert.throws(() => assertModelCapabilities([{ ...valid, priority: 1.5 }]), /priority/)
  })

  it('rejects an unknown cost or speed tier', () => {
    assert.throws(() => assertModelCapabilities([{ ...valid, cost: 'premium' }]), /cost/)
    assert.throws(() => assertModelCapabilities([{ ...valid, speed: 'instant' }]), /speed/)
  })

  it('rejects an empty pool', () => {
    assert.throws(() => assertModelCapabilities([{ ...valid, pool: '' }]), /pool/)
  })

  it('rejects an undeclared work nature', () => {
    assert.throws(
      () => assertModelCapabilities([{ ...valid, natures: ['flash'] as unknown as ModelCapabilityTag['natures'] }]),
      /work natures/,
    )
  })

  it('rejects duplicate routes', () => {
    assert.throws(
      () => assertModelCapabilities([valid, { ...valid, priority: 1 }]),
      /repeats capabilities for "p\/m"/,
    )
  })
})

describe('selectModelsForFanout', () => {
  const routes = [route('p1', 'm1'), route('p2', 'm2')]
  const capabilities: ModelCapabilityTag[] = [
    capability({ provider: 'p1', model: 'm1', natures: ['code'], autoSelectable: true, pool: 'poolA' }),
    capability({ provider: 'p2', model: 'm2', natures: ['code'], autoSelectable: true, pool: 'poolB' }),
  ]
  const headroom = new Map([['poolA', 1], ['poolB', 1]])

  it('spreads requests across pools with headroom', () => {
    const assignments = selectModelsForFanout(
      [{ nature: 'code' }, { nature: 'code' }],
      routes,
      capabilities,
      headroom,
    )
    assert.deepEqual(assignments.map(assignment => assignment.route), [route('p1', 'm1'), route('p2', 'm2')])
    assert.deepEqual(assignments.map(assignment => assignment.pool), ['poolA', 'poolB'])
    assert.deepEqual(assignments.map(assignment => assignment.oversubscribed), [false, false])
  })

  it('falls back to the best candidate and flags oversubscribed when every pool is full', () => {
    const assignments = selectModelsForFanout(
      [{ nature: 'code' }, { nature: 'code' }],
      routes,
      capabilities,
      new Map([['poolA', 1], ['poolB', 0]]),
    )
    assert.equal(assignments[0]?.oversubscribed, false)
    assert.deepEqual(assignments[1], {
      nature: 'code', route: route('p1', 'm1'), pool: 'poolA', oversubscribed: true,
    })
  })

  it('uses the provider id as the pool when undeclared', () => {
    const undeclared: ModelCapabilityTag[] = [
      capability({ provider: 'p1', model: 'm1', natures: ['code'], autoSelectable: true }),
      capability({ provider: 'p2', model: 'm2', natures: ['code'], autoSelectable: true }),
    ]
    const assignments = selectModelsForFanout(
      [{ nature: 'code' }, { nature: 'code' }],
      routes,
      undeclared,
      new Map([['p1', 1], ['p2', 1]]),
    )
    assert.deepEqual(assignments.map(assignment => assignment.pool), ['p1', 'p2'])
  })

  it('never spreads sensitive tasks beyond the dedicated route', () => {
    const sensitiveRoutes = [route('p1', 'LKL-GLM-5.2-FP8'), route('p2', 'm2')]
    const sensitiveCaps: ModelCapabilityTag[] = [
      capability({ provider: 'p1', model: 'LKL-GLM-5.2-FP8', natures: [], autoSelectable: true, pool: 'local' }),
      capability({ provider: 'p2', model: 'm2', natures: ['code'], autoSelectable: true, pool: 'poolB' }),
    ]
    const assignments = selectModelsForFanout(
      [{ nature: 'sensitive' }, { nature: 'sensitive' }],
      sensitiveRoutes,
      sensitiveCaps,
      new Map([['local', 1], ['poolB', 1]]),
    )
    assert.deepEqual(assignments.map(assignment => assignment.route), [
      route('p1', 'LKL-GLM-5.2-FP8'), route('p1', 'LKL-GLM-5.2-FP8'),
    ])
    assert.deepEqual(assignments.map(assignment => assignment.oversubscribed), [false, true])
  })

  it('throws when a nature has no authorized candidate', () => {
    assert.throws(
      () => selectModelsForFanout([{ nature: 'research' }], routes, capabilities, headroom),
      /automatic routing requires an allowed auto-selectable model serving the "research" work nature/,
    )
  })
})

describe('modelPoolOf', () => {
  it('returns the declared pool, or the provider id when undeclared', () => {
    assert.equal(
      modelPoolOf(capability({ provider: 'p', model: 'm', natures: [], autoSelectable: true, pool: 'poolX' })),
      'poolX',
    )
    assert.equal(
      modelPoolOf(capability({ provider: 'p', model: 'm', natures: [], autoSelectable: true })),
      'p',
    )
  })
})

describe('modelPoolForRoute', () => {
  const capabilities: ModelCapabilityTag[] = [
    capability({ provider: 'p1', model: 'm1', natures: [], autoSelectable: true, pool: 'poolA' }),
    capability({ provider: 'p2', model: 'm2', natures: [], autoSelectable: true }),
  ]

  it('resolves a declared pool, else the route provider', () => {
    assert.equal(modelPoolForRoute(capabilities, route('p1', 'm1')), 'poolA')
    assert.equal(modelPoolForRoute(capabilities, route('p2', 'm2')), 'p2')
    assert.equal(modelPoolForRoute(capabilities, route('p3', 'm3')), 'p3')
  })
})

describe('selectModelsForNature', () => {
  const routes = [route('p1', 'm1'), route('p2', 'm2')]
  const capabilities: ModelCapabilityTag[] = [
    capability({ provider: 'p1', model: 'm1', natures: ['code'], autoSelectable: true, pool: 'poolA' }),
    capability({ provider: 'p2', model: 'm2', natures: ['research'], autoSelectable: true, pool: 'poolB' }),
  ]

  it('restricts candidates to the requested work nature', () => {
    const assignments = selectModelsForNature(
      'research',
      2,
      routes,
      capabilities,
      new Map([['poolA', 1], ['poolB', 1]]),
    )
    assert.deepEqual(assignments.map(assignment => assignment.route), [route('p2', 'm2'), route('p2', 'm2')])
    assert.deepEqual(assignments.map(assignment => assignment.nature), ['research', 'research'])
    assert.deepEqual(assignments.map(assignment => assignment.oversubscribed), [false, true])
  })

  it('throws when no candidate serves the nature', () => {
    assert.throws(
      () => selectModelsForNature('discussion', 1, routes, capabilities, new Map([['poolA', 1]])),
      /no allowed auto-selectable model serves the "discussion" work nature/,
    )
  })
})

describe('taskCategoryToNature', () => {
  it('maps task categories onto work natures', () => {
    assert.equal(taskCategoryToNature('code'), 'code')
    assert.equal(taskCategoryToNature('reasoning'), 'research')
    assert.equal(taskCategoryToNature('simple'), 'simple')
    assert.equal(taskCategoryToNature('sensitive'), 'sensitive')
  })
})

describe('selectModelForNature', () => {
  const routes = [route('p1', 'm1'), route('p2', 'm2'), route('p3', 'm3')]
  const capabilities: ModelCapabilityTag[] = [
    capability({ provider: 'p1', model: 'm1', natures: ['code', 'test'], autoSelectable: true, pool: 'poolA' }),
    capability({ provider: 'p2', model: 'm2', natures: ['research', 'discussion'], autoSelectable: true, pool: 'poolB' }),
    capability({ provider: 'p3', model: 'm3', natures: ['simple'], autoSelectable: true, pool: 'poolC' }),
  ]

  it('selects the best route serving the requested nature', () => {
    assert.deepEqual(selectModelForNature('test', routes, capabilities), route('p1', 'm1'))
    assert.deepEqual(selectModelForNature('discussion', routes, capabilities), route('p2', 'm2'))
    assert.deepEqual(selectModelForNature('simple', routes, capabilities), route('p3', 'm3'))
  })

  it('throws when no candidate serves the nature', () => {
    assert.throws(
      () => selectModelForNature('sensitive', routes, capabilities),
      /sensitive subagent tasks require "LKL-GLM-5.2-FP8"/,
    )
  })
})

describe('classifyDelegationTask', () => {
  it('uses the router nature when the router answers', async () => {
    const router: TaskClassifier = { classify: async () => ({ nature: 'research' }) }
    const classified = await classifyDelegationTask(router, 'fix bug', 'analyze the architecture')
    assert.deepEqual(classified, { nature: 'research', category: 'reasoning', source: 'router' })
  })

  it('falls back to the keyword classifier when the router is absent or unavailable', async () => {
    const absent = await classifyDelegationTask(undefined, 'fix bug', 'implement the parser')
    assert.deepEqual(absent, { nature: 'code', category: 'code', source: 'keywords' })
    const failing: TaskClassifier = { classify: async () => undefined }
    const fallenBack = await classifyDelegationTask(failing, 'fix bug', 'implement the parser')
    assert.deepEqual(fallenBack, { nature: 'code', category: 'code', source: 'keywords' })
  })
})
