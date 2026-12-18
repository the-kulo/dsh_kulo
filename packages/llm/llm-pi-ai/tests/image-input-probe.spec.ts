import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, it } from 'vitest'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as piAiPlugin from '../src/index.ts'

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

interface ImageRequestPayload {
  messages?: { content?: string | { type: string; image_url?: { url?: string } }[] }[]
}

interface Fixture {
  /** Model ids the listing endpoint advertises from now on. */
  listed: string[]
  imageRequests: ImageRequestPayload[]
  listen(): Promise<string>
  close(): Promise<void>
}

const fixtures = new Set<Fixture>()
const owners = new Set<Fiber>()

function fixture(): Fixture {
  const imageRequests: ImageRequestPayload[] = []
  let server: Server | undefined
  const owned: Fixture = {
    listed: [],
    imageRequests,
    async listen() {
      server = createServer(async (request, response) => {
        if (request.method === 'GET' && request.url === '/v1/models') {
          response.writeHead(200, { 'content-type': 'application/json' })
          response.end(JSON.stringify({ data: owned.listed.map(id => ({ id })) }))
          return
        }
        if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
          response.writeHead(404).end()
          return
        }
        let body = ''
        for await (const chunk of request) body += String(chunk)
        const payload = JSON.parse(body) as ImageRequestPayload
        imageRequests.push(payload)
        if (body.includes('probe-reject')) {
          response.writeHead(400, { 'content-type': 'application/json' })
          response.end(JSON.stringify({ error: { message: 'image input is not supported' } }))
          return
        }
        const chunk = (model: string, delta: object, finish: string | null): string => `data: ${JSON.stringify({
          id: 'probe-accept', object: 'chat.completion.chunk', created: 0, model,
          choices: [{ index: 0, delta, finish_reason: finish }],
        })}`
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.end([
          chunk('probe-accept', { content: 'O' }, null),
          chunk('probe-accept', {}, 'stop'),
          'data: [DONE]',
          '',
        ].join('\n\n'))
      })
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
      const address = server.address() as AddressInfo
      return `http://127.0.0.1:${address.port}/v1`
    },
    async close() {
      if (server === undefined) return
      const closing = server
      server = undefined
      closing.closeAllConnections()
      await new Promise<void>((resolve, reject) => {
        closing.close(error => { if (error === undefined) resolve(); else reject(error) })
      })
    },
  }
  fixtures.add(owned)
  return owned
}

async function compose(baseURL: string, probe: { imageInputProbe?: boolean; imageInputProbeLimit?: number } = {}) {
  const ctx = new Context()
  owners.add(await ctx.plugin(LlmRuntime))
  const plugin = await ctx.plugin(piAiPlugin, {
    providers: {
      'probe-test': {
        api: 'openai-completions',
        baseURL,
        headers: { authorization: 'Bearer test-key' },
        models: [{ id: 'configured-image', input: ['text', 'image'] }],
        ...probe,
      },
    },
  })
  const llm = ctx.get('llm')
  assert.ok(llm)
  // The plugin warms the catalog at mount. Settle that pass while the listing is
  // still empty, so later assertions own exactly the refreshes they trigger.
  await llm.refreshModels()
  return { ctx, llm, plugin }
}

afterEach(async () => {
  // Quiesce plugin work before closing its loopback fixture, including failure paths.
  await Promise.all([...owners].map(owner => owner.dispose()))
  owners.clear()
  await Promise.all([...fixtures].map(owned => owned.close()))
  fixtures.clear()
})

describe('discovered image-input probing', () => {
  it('sends the Base64 PNG before publishing capabilities and retains only successful observations', async () => {
    const owned = fixture()
    const { llm, plugin } = await compose(await owned.listen())
    assert.equal(owned.imageRequests.length, 0, 'the empty listing probes nothing')

    owned.listed = ['probe-accept', 'probe-reject']
    assert.deepEqual(await llm.refreshModels(), [{ provider: 'probe-test', status: 'refreshed', added: 2 }])
    assert.deepEqual((await llm.listModels('probe-test')).map(model => [model.id, model.inputModalities]), [
      ['configured-image', ['text', 'image']],
      ['probe-accept', ['text', 'image']],
      ['probe-reject', ['text']],
    ])
    assert.equal(owned.imageRequests.length, 2)
    const content = owned.imageRequests[0]?.messages?.[0]?.content
    assert.ok(Array.isArray(content))
    assert.equal(
      content.find(block => block.type === 'image_url')?.image_url?.url,
      `data:image/png;base64,${PNG_BASE64}`,
    )

    await llm.refreshModels()
    assert.equal(owned.imageRequests.length, 3, 'a successful observation is reused; an inconclusive one is retried')
    assert.ok(owned.imageRequests.every(request => JSON.stringify(request).includes('image_url')))

    await plugin.dispose()
    assert.deepEqual(llm.listProviders(), [], 'disposal withdraws the route')
    assert.equal(owned.imageRequests.length, 3, 'disposal starts no further probes')
  })

  it('does not send probe requests when imageInputProbe is false', async () => {
    const owned = fixture()
    const { llm } = await compose(await owned.listen(), { imageInputProbe: false })

    owned.listed = ['probe-accept', 'probe-reject']
    assert.deepEqual(await llm.refreshModels(), [{ provider: 'probe-test', status: 'refreshed', added: 2 }])
    assert.deepEqual((await llm.listModels('probe-test')).map(model => model.inputModalities), [
      ['text', 'image'], ['text'], ['text'],
    ])
    assert.equal(owned.imageRequests.length, 0)
  })

  it('bounds probes per refresh and covers the remaining models on the next one', async () => {
    const owned = fixture()
    const { llm } = await compose(await owned.listen(), { imageInputProbeLimit: 1 })

    owned.listed = ['probe-accept', 'probe-second']
    await llm.refreshModels()
    assert.deepEqual((await llm.listModels('probe-test')).map(model => [model.id, model.inputModalities]), [
      ['configured-image', ['text', 'image']],
      ['probe-accept', ['text', 'image']],
      ['probe-second', ['text']],
    ])
    assert.equal(owned.imageRequests.length, 1, 'one bounded probe per refresh')

    await llm.refreshModels()
    assert.deepEqual((await llm.listModels('probe-test')).map(model => model.inputModalities), [
      ['text', 'image'], ['text', 'image'], ['text', 'image'],
    ])
    assert.equal(owned.imageRequests.length, 2, 'the retained observation frees the next budget')
  })
})
