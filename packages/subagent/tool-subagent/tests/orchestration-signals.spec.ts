import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import {
  classifyWorkKind,
  deriveOrchestrationSignals,
  isTestPath,
  mentionedFiles,
} from '../src/orchestration-signals.ts'

describe('classifyWorkKind', () => {
  it('recognizes discussion, testing, and research', () => {
    assert.equal(classifyWorkKind('design discussion', 'compare options for the cache layer'), 'discussion')
    assert.equal(classifyWorkKind('add tests', 'write unit tests for the parser'), 'test')
    assert.equal(classifyWorkKind('research', 'investigate the feasibility of SQLite'), 'research')
  })

  it('defaults to code', () => {
    assert.equal(classifyWorkKind('fix bug', 'fix the failing search form'), 'code')
    assert.equal(classifyWorkKind('实现', '给模块加上重试'), 'code')
  })
})

describe('deriveOrchestrationSignals', () => {
  it('counts independent top-level directories as units', () => {
    const signals = deriveOrchestrationSignals('implement', 'build the feature', {
      files: ['src/a/index.ts', 'src/b/index.ts', 'docs/guide.md'],
      verifiable: true,
    })
    assert.equal(signals.units, 2)
    assert.equal(signals.coupled, false)
    assert.equal(signals.verifiable, true)
    assert.equal(signals.kind, 'code')
  })

  it('treats a root manifest or root-level file as coupled', () => {
    assert.equal(deriveOrchestrationSignals('chore', 'bump deps', {
      files: ['package.json', 'src/a/index.ts'],
      verifiable: true,
    }).coupled, true)
    assert.equal(deriveOrchestrationSignals('chore', 'edit readme', {
      files: ['README.md'],
      verifiable: false,
    }).coupled, true)
  })

  it('degrades unknown files to one independent unit', () => {
    const signals = deriveOrchestrationSignals('fix', 'fix it', { files: [], verifiable: false })
    assert.equal(signals.units, 1)
    assert.equal(signals.coupled, false)
  })
})

describe('mentionedFiles', () => {
  it('extracts distinct path-like tokens in first-mention order', () => {
    const text = 'Touch src/a/index.ts and packages/b/x.ts, then src/a/index.ts again.'
    assert.deepEqual(mentionedFiles(text), ['src/a/index.ts', 'packages/b/x.ts'])
  })

  it('strips trailing punctuation and ignores bare words', () => {
    assert.deepEqual(mentionedFiles('see docs/guide.md, and README'), ['docs/guide.md'])
  })
})

describe('isTestPath', () => {
  it('recognizes test directories and suffixes', () => {
    assert.equal(isTestPath('src/a/index.test.ts'), true)
    assert.equal(isTestPath('src/__tests__/a.ts'), true)
    assert.equal(isTestPath('tests/a.spec.ts'), true)
    assert.equal(isTestPath('src/a/index.ts'), false)
  })
})
