import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { countBySeverity, mergeFindings, renderMarkdown, writeReport } from '../src/report.ts'
import type { Finding, Report, Severity, StepResult, UiSnapshot } from '../src/types.ts'

/** Build one finding with defaults. */
function finding(partial: Partial<Finding>): Finding {
  return {
    rule: 'rule.id',
    category: 'consistency',
    severity: 'minor',
    title: 'A problem',
    detail: 'Why it matters.',
    element: undefined,
    source: 'analyzer',
    evidence: { step: 0, url: 'https://example.test/', screenshot: undefined },
    ...partial,
  }
}

/** An empty snapshot for report fixtures. */
const emptySnapshot: UiSnapshot = {
  url: 'https://example.test/',
  title: 'Example',
  lang: 'en',
  viewport: { width: 1280, height: 800 },
  scrollWidth: 1280,
  scrollHeight: 800,
  hasViewportMeta: true,
  outlineSuppressedSelectors: [],
  elements: [],
  images: [],
  headings: [],
}

/** An executed step. */
function step(index: number, findings: readonly Finding[]): StepResult {
  return { index, label: `step-${index}`, action: 'snapshot', snapshot: emptySnapshot, screenshot: `step-${index}.png`, findings }
}

/** A report. */
function report(findings: readonly Finding[], steps: readonly StepResult[] = [step(0, findings)]): Report {
  return { scenario: 'Demo', url: 'https://example.test/', startedAt: '2026-01-01T00:00:00.000Z', steps, findings }
}

describe('mergeFindings', () => {
  it('keeps the most severe sighting of one rule and element', () => {
    const key = { rule: 'contrast.insufficient', element: 'p.muted' } as const
    const merged = mergeFindings([
      finding({ ...key, severity: 'minor' }),
      finding({ ...key, severity: 'major' }),
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0]?.severity).toBe('major')
  })

  it('separates findings that point at different elements', () => {
    const merged = mergeFindings([
      finding({ rule: 'typography.tinyText', element: 'p.a' }),
      finding({ rule: 'typography.tinyText', element: 'p.b' }),
    ])
    expect(merged).toHaveLength(2)
  })

  it('orders by severity then rule', () => {
    const merged = mergeFindings([
      finding({ rule: 'b.rule', severity: 'nit' }),
      finding({ rule: 'z.rule', severity: 'blocker' }),
      finding({ rule: 'a.rule', severity: 'major' }),
    ])
    expect(merged.map(item => item.severity)).toEqual<Severity[]>(['blocker', 'major', 'nit'])
  })
})

describe('countBySeverity', () => {
  it('counts every severity bucket', () => {
    const counts = countBySeverity([
      finding({ severity: 'blocker' }),
      finding({ severity: 'blocker' }),
      finding({ severity: 'nit' }),
    ])
    expect(counts).toEqual<ReturnType<typeof countBySeverity>>({ blocker: 2, major: 0, minor: 0, nit: 1 })
  })
})

describe('renderMarkdown', () => {
  it('names the scenario, target, and counts', () => {
    const text = renderMarkdown(report([finding({ severity: 'major', title: 'Broken thing' })]))
    expect(text).toContain('# UI QA report: Demo')
    expect(text).toContain('https://example.test/')
    expect(text).toContain('[major] Broken thing')
    expect(text).toContain('1 major')
  })

  it('says so when nothing was found', () => {
    expect(renderMarkdown(report([]))).toContain('No observable problems')
  })
})

describe('writeReport', () => {
  const directories: string[] = []

  afterEach(() => {
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
  })

  it('writes JSON and Markdown into the directory', () => {
    const directory = mkdtempSync(join(tmpdir(), 'ui-qa-report-'))
    directories.push(directory)
    const written = writeReport(directory, report([finding({ severity: 'minor', title: 'Polished away' })]))
    expect(readFileSync(written.jsonFile, 'utf8')).toContain('"title": "Polished away"')
    expect(readFileSync(written.markdownFile, 'utf8')).toContain('[minor] Polished away')
  })
})
