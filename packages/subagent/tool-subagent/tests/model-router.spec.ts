import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import { classifyWithModelRouter, MODEL_ROUTER_LABELS } from '../src/model-router.ts'

const OPTIONS = { endpoint: 'http://router.local:8765', labels: MODEL_ROUTER_LABELS, timeoutMs: 1000 }

function jsonStub(body: unknown, status = 200): typeof fetch {
  return async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('classifyWithModelRouter', () => {
  it('returns the top nature and every score', async () => {
    const result = await classifyWithModelRouter('implement the parser', {
      ...OPTIONS,
      fetch: jsonStub({ top: 'code: writing code', scores: { code: 0.9, test: 0.4 } }),
    })
    assert.deepEqual(result, { nature: 'code', scores: { code: 0.9, test: 0.4 } })
  })

  it('posts the text and labels to a trailing-slash-free endpoint', async () => {
    let seen = ''
    const fetchImpl = async (input: string | URL | Request) => {
      seen = String(input)
      return new Response(JSON.stringify({ top: 'simple: casual', scores: { simple: 0.7 } }), { status: 200 })
    }
    const result = await classifyWithModelRouter('translate this', {
      ...OPTIONS,
      endpoint: 'http://router.local:8765/',
      fetch: fetchImpl,
    })
    assert.equal(seen, 'http://router.local:8765/v1/classify')
    assert.equal(result?.nature, 'simple')
  })

  it('resolves undefined on a non-2xx response', async () => {
    const result = await classifyWithModelRouter('text', {
      ...OPTIONS,
      fetch: jsonStub({ top: 'code: x', scores: { code: 1 } }, 500),
    })
    assert.equal(result, undefined)
  })

  it('resolves undefined on a malformed body', async () => {
    const missingTop = await classifyWithModelRouter('text', { ...OPTIONS, fetch: jsonStub({ scores: { code: 1 } }) })
    const missingScores = await classifyWithModelRouter('text', { ...OPTIONS, fetch: jsonStub({ top: 'code: x' }) })
    const unknownTop = await classifyWithModelRouter('text', { ...OPTIONS, fetch: jsonStub({ top: 'other: x', scores: { code: 1 } }) })
    assert.equal(missingTop, undefined)
    assert.equal(missingScores, undefined)
    assert.equal(unknownTop, undefined)
  })

  it('resolves undefined when the transport fails', async () => {
    const offline = async (): Promise<Response> => { throw new Error('router offline') }
    const result = await classifyWithModelRouter('text', { ...OPTIONS, fetch: offline })
    assert.equal(result, undefined)
  })
})
