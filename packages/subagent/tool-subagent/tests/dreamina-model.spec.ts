import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import {
  dreaminaDelegationDirective,
  resolveDreaminaModel,
  type DreaminaModelContext,
} from '../src/dreamina-model.ts'
import type { DreaminaModelResolution } from '@deepseek-ai/dsh-dreamina-account/types'

/** A composition stub that answers the one lookup the module performs. */
const context = (resolution: DreaminaModelResolution | undefined): DreaminaModelContext => ({
  get: (name) => {
    if (name !== 'dreaminaAccount' || resolution === undefined) return undefined
    return { resolveModel: () => Promise.resolve(resolution) }
  },
})

/** A resolved catalog entry keyed by its canonical id. */
const resolved = (model: string): DreaminaModelResolution => ({
  status: 'resolved',
  model: { type: 'image', model, displayName: model, aliases: [] },
})

describe('resolveDreaminaModel', () => {
  it('returns undefined when the delegation named no model', async () => {
    assert.equal(await resolveDreaminaModel(context(undefined), undefined), undefined)
  })

  it('rejects a non-string or empty id', async () => {
    await assert.rejects(() => resolveDreaminaModel(context(undefined), ''), /non-empty/)
    await assert.rejects(() => resolveDreaminaModel(context(undefined), 7), /non-empty/)
  })

  it('fails loud when the dreamina service is absent', async () => {
    await assert.rejects(
      () => resolveDreaminaModel(context(undefined), 'seedream_5.0_pro'),
      /requires the dreamina-account service/,
    )
  })

  it('returns the canonical id the catalog resolved', async () => {
    assert.equal(
      await resolveDreaminaModel(context(resolved('seedream_5.0_pro')), 'seedream_5.0_pro'),
      'seedream_5.0_pro',
    )
  })

  it('rejects an id the catalog does not know', async () => {
    await assert.rejects(
      () => resolveDreaminaModel(context({ status: 'unknown' }), 'not_a_model'),
      /not in the 即梦 catalog/,
    )
  })

  it('reports an unreadable catalog with its reason and diagnostic', async () => {
    await assert.rejects(
      () => resolveDreaminaModel(
        context({ status: 'unavailable', reason: 'cli-not-found', message: 'missing' }),
        'seedream_5.0_pro',
      ),
      /\(cli-not-found\): missing/,
    )
  })
})

describe('dreaminaDelegationDirective', () => {
  it('names the resolved model so the child Skill can read it', () => {
    assert.match(dreaminaDelegationDirective('seedream_5.0_pro'), /seedream_5\.0_pro/)
  })
})
