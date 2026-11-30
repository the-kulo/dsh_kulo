import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import { rankModelProfiles } from '../src/index.ts'
import {
  failoverChain, LOCAL_MODELS, PROFILES, ROUTING,
} from './gateway-dataset.ts'

const names = (chain: readonly { model: string }[]): string[] => chain.map(profile => profile.model)

describe('gateway dataset', () => {
  it('ranks the workspace chain by intelligence level first', () => {
    assert.deepEqual(names(failoverChain('workspace')), [
      'deepseek-v4-pro', 'gpt-5.3-codex', 'kimi-k2', 'glm-5', 'deepseek-v4-flash',
    ])
  })

  it('matches the work nature only inside one level', () => {
    const sensitive = rankModelProfiles(
      ROUTING.workspace
        .filter(route => route.provider !== 'local')
        .map(route => PROFILES.find(profile => profile.provider === route.provider && profile.model === route.model)!),
      'sensitive',
    )
    // glm-5 and kimi-k2 share level 4; only glm-5 serves sensitive, so it wins.
    assert.deepEqual(names(sensitive).slice(2, 4), ['glm-5', 'kimi-k2'])
    // Level still dominates: the level-3 flash stays last even though it serves code.
    assert.equal(sensitive.at(-1)?.model, 'deepseek-v4-flash')
  })

  it('keeps the quick-qa chain short and level-ordered', () => {
    assert.deepEqual(names(failoverChain('quick-qa')), ['kimi-k2', 'deepseek-v4-flash'])
  })

  it('filters the secure chain to the declared local models', () => {
    // The dataset deliberately lists a remote level-4 model in the secure zone;
    // the residency boundary drops it so it cannot outrank the local model.
    assert.deepEqual(names(failoverChain('secure')), ['LKL-GLM-5.2-FP8'])
    assert.deepEqual(LOCAL_MODELS, ['LKL-GLM-5.2-FP8'])
  })

  it('advances the chain without wrapping', () => {
    const chain = failoverChain('workspace')
    assert.equal(chain[0]?.model, 'deepseek-v4-pro')
    assert.equal(chain.at(-1)?.model, 'deepseek-v4-flash')
    // The last route has no successor: the chain never wraps.
    assert.equal(chain.slice(chain.length).find(route => route !== chain.at(-1)), undefined)
  })
})
