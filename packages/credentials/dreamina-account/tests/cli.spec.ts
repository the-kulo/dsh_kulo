import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import { dreaminaModelFrom } from '../src/cli.ts'

describe('dreaminaModelFrom', () => {
  it('projects a catalog item with its aliases', () => {
    assert.deepEqual(
      dreaminaModelFrom({ type: 'image', model: 'seedream_5.5', displayName: 'Seedream 5.5', aliases: ['5.5'] }),
      { type: 'image', model: 'seedream_5.5', displayName: 'Seedream 5.5', aliases: ['5.5'] },
    )
  })

  it('defaults aliases to none and drops non-string entries', () => {
    assert.deepEqual(
      dreaminaModelFrom({ type: 'video', model: 'seedance_2.5', displayName: 'Seedance 2.5', aliases: [1, 'x', ''] }),
      { type: 'video', model: 'seedance_2.5', displayName: 'Seedance 2.5', aliases: ['x'] },
    )
  })

  it('rejects an unknown type, a missing field, or a non-object', () => {
    assert.equal(dreaminaModelFrom({ type: 'other', model: 'x', displayName: 'X' }), undefined)
    assert.equal(dreaminaModelFrom({ type: 'image', displayName: 'X' }), undefined)
    assert.equal(dreaminaModelFrom({ type: 'image', model: 'x' }), undefined)
    assert.equal(dreaminaModelFrom(null), undefined)
    assert.equal(dreaminaModelFrom('image'), undefined)
  })
})
