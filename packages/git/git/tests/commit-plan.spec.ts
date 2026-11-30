/** Commit planner: prompt rendering, reply validation, and route ordering. */

import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session'
import {
  PLAN_SYSTEM,
  parsePlan,
  renderPlanPrompt,
  selectPlanRoutes,
} from '../src/commit-plan.ts'

const sessionId = 'session-1' as SessionId

describe('renderPlanPrompt', () => {
  it('lists every change and the session id', () => {
    const prompt = renderPlanPrompt({
      changes: [
        { path: 'packages/git/git/src/local.ts', state: 'modified' },
        { path: 'packages/workspace/workspace/src/entity.ts', state: 'added' },
      ],
      sessionId,
      recentSubjects: ['fix(git): declare the workspace registry dependency'],
    })

    assert.match(prompt, /modified packages\/git\/git\/src\/local\.ts/)
    assert.match(prompt, /added packages\/workspace\/workspace\/src\/entity\.ts/)
    assert.match(prompt, /Session id: session-1/)
    assert.match(prompt, /fix\(git\): declare/)
  })

  it('caps the rendered change list', () => {
    const changes = Array.from({ length: 250 }, (_, index) => ({ path: `f${index}.txt`, state: 'modified' }))
    const prompt = renderPlanPrompt({ changes, sessionId, recentSubjects: [] })

    assert.equal(prompt.includes('f199.txt'), true)
    assert.equal(prompt.includes('f200.txt'), false)
  })
})

describe('parsePlan', () => {
  const known = new Set(['a.ts', 'b.ts', 'c.ts'])

  it('accepts a bare array and keeps declaration order', () => {
    const plan = parsePlan(JSON.stringify([
      { module: 'git', paths: ['a.ts'], message: 'Add push support' },
      { module: 'workspace', paths: ['b.ts', 'c.ts'], message: 'Record the promotion chain' },
    ]), known)

    assert.deepEqual(plan, [
      { module: 'git', paths: ['a.ts'], message: 'Add push support' },
      { module: 'workspace', paths: ['b.ts', 'c.ts'], message: 'Record the promotion chain' },
    ])
  })

  it('accepts a fenced reply', () => {
    const plan = parsePlan('```json\n[{"module":"git","paths":["a.ts"],"message":"Add push"}]\n```', known)
    assert.equal(plan?.length, 1)
  })

  it('drops unknown paths, duplicate claims, and empty groups', () => {
    const plan = parsePlan(JSON.stringify([
      { module: 'git', paths: ['a.ts', 'ghost.ts', 'b.ts'], message: 'First' },
      { module: 'dup', paths: ['b.ts', 'c.ts'], message: 'Second' },
      { module: 'empty', paths: ['ghost.ts'], message: 'Third' },
    ]), known)

    assert.deepEqual(plan, [
      { module: 'git', paths: ['a.ts', 'b.ts'], message: 'First' },
      { module: 'dup', paths: ['c.ts'], message: 'Second' },
    ])
  })

  it('reduces a multi-line message to its first line and bounds its length', () => {
    const long = `${'x'.repeat(200)}.`
    const plan = parsePlan(JSON.stringify([
      { module: 'git', paths: ['a.ts'], message: `Subject line\n\nbody` },
      { module: 'ws', paths: ['b.ts'], message: long },
    ]), known)

    assert.equal(plan?.[0]?.message, 'Subject line')
    assert.equal(plan?.[1]?.message.length, 120)
  })

  it('rejects non-array, malformed, and empty replies', () => {
    assert.equal(parsePlan('not json', known), undefined)
    assert.equal(parsePlan('{"module":"git"}', known), undefined)
    assert.equal(parsePlan('[]', known), undefined)
    assert.equal(parsePlan('[{"module":"git","paths":"a.ts","message":"x"}]', known), undefined)
    assert.equal(parsePlan('[{"module":"git","paths":["a.ts"],"message":""}]', known), undefined)
    assert.equal(parsePlan('[{"module":"git","paths":["a.ts"],"message":"x"}, null]', known), undefined)
  })

  it('caps the number of groups', () => {
    const entries = Array.from({ length: 12 }, (_, index) => ({
      module: `m${index}`,
      paths: [`p${index}`],
      message: `Change ${index}`,
    }))
    const plan = parsePlan(JSON.stringify(entries), new Set(entries.map(entry => entry.paths[0]).filter((path): path is string => path !== undefined)))
    assert.equal(plan?.length, 8)
  })

  it('exposes the system contract that pins the response shape', () => {
    assert.match(PLAN_SYSTEM, /JSON array/)
    assert.match(PLAN_SYSTEM, /"module"/)
    assert.match(PLAN_SYSTEM, /exactly once/)
  })
})

describe('selectPlanRoutes', () => {
  const live = new Set(['deepseek', 'openai', 'local'])
  const routing = [
    { provider: 'openai', model: 'gpt', tier: 'pool' as const },
    { provider: 'deepseek', model: 'chat', tier: 'expert' as const },
    { provider: 'offline', model: 'none', tier: 'local' as const },
    { provider: 'deepseek', model: 'chat', tier: 'expert' as const },
  ]

  it('tries the session route first, then live routes by tier and table order', () => {
    const routes = selectPlanRoutes(
      { provider: 'openai', model: 'gpt' },
      routing,
      live,
      3,
    )

    assert.deepEqual(routes, [
      { provider: 'openai', model: 'gpt' },
      { provider: 'deepseek', model: 'chat' },
    ])
  })

  it('skips the current route when it is outside the table', () => {
    const routes = selectPlanRoutes(undefined, routing, live, 5)
    assert.deepEqual(routes, [
      { provider: 'deepseek', model: 'chat' },
      { provider: 'openai', model: 'gpt' },
    ])
  })

  it('returns the session route alone when nothing else is live', () => {
    const routes = selectPlanRoutes(
      { provider: 'openai', model: 'gpt' },
      routing,
      new Set(),
      3,
    )
    assert.deepEqual(routes, [{ provider: 'openai', model: 'gpt' }])
  })
})
