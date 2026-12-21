/**
 * End-to-end coverage for the prototype. These specs launch a real browser, so
 * they stay opt-in: run them with UIQA_E2E=1.
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { runQa } from '../src/runner.ts'

const enabled = process.env['UIQA_E2E'] === '1'
const fixture = fileURLToPath(new URL('../fixtures/defective.html', import.meta.url))
const spriteFixture = fileURLToPath(new URL('../fixtures/sprite-shell.html', import.meta.url))
const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe.skipIf(!enabled)('ui-qa end to end', () => {
  it('finds planted defects and writes a report', async () => {
    const outputDir = mkdtempSync(join(tmpdir(), 'ui-qa-e2e-'))
    directories.push(outputDir)
    const report = await runQa({ url: fixture, outputDir })
    const rules = new Set(report.findings.map(item => item.rule))
    expect(rules.has('contrast.insufficient')).toBe(true)
    expect(rules.has('visual-hierarchy.multiplePrimaries')).toBe(true)
    expect(report.steps.some(step => step.snapshot !== undefined)).toBe(true)
    expect(existsSync(join(outputDir, 'report.md'))).toBe(true)
    expect(existsSync(join(outputDir, 'report.json'))).toBe(true)
  }, 180_000)

  it('runs a scripted scenario with interaction', async () => {
    const outputDir = mkdtempSync(join(tmpdir(), 'ui-qa-e2e-'))
    directories.push(outputDir)
    const report = await runQa({
      url: fixture,
      outputDir,
      scenario: {
        name: 'Fill the form',
        persona: { role: 'evaluator', goal: 'complete signup' },
        steps: [
          { action: 'navigate', url: fixture },
          { action: 'wait', ms: 400 },
          { action: 'click', selector: '#email' },
          { action: 'type', selector: '#email', text: 'priya@example.com' },
          { action: 'snapshot', label: 'filled' },
        ],
      },
    })
    expect(report.steps).toHaveLength(5)
    const filled = report.steps.at(-1)
    expect(filled?.snapshot?.elements.find(element => element.attrs['id'] === 'email')?.attrs['value']).toBeUndefined()
    expect(filled?.findings.length).toBeGreaterThan(0)
  }, 180_000)

  it('observes the interface behind a large SVG sprite', async () => {
    const outputDir = mkdtempSync(join(tmpdir(), 'ui-qa-e2e-'))
    directories.push(outputDir)
    const report = await runQa({ url: spriteFixture, outputDir })
    const snapshot = report.steps.find(step => step.snapshot !== undefined)?.snapshot
    expect(snapshot?.elements.some(element => element.attrs['id'] === 'email')).toBe(true)
    expect(report.findings.map(item => item.rule)).toContain('forms.placeholderOnlyLabel')
    // tabindex on a heading is focus management, not a pointer target.
    expect(report.findings.filter(item => item.rule === 'interaction.smallTarget' && item.element === 'h1')).toHaveLength(0)
  }, 180_000)
})
