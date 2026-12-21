/**
 * Scenario runner: drives the browser through one persona's exploration script
 * and turns each observation into findings.
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { analyzeSnapshot } from './analyzers.ts'
import { Browser, type ViewportSize } from './browser.ts'
import { collectorExpression } from './collector.ts'
import type { VisionJudge } from './judge.ts'
import { mergeFindings, stepFindings, writeReport } from './report.ts'
import type { Finding, Report, Scenario, ScenarioStep, StepResult, UiSnapshot } from './types.ts'

/** One QA run's inputs. */
export interface RunOptions {
  /** Entry URL used by the default scenario. */
  readonly url: string
  /** Exploration script; a landing-page pass is used when omitted. */
  readonly scenario?: Scenario | undefined
  /** Directory that receives screenshots and reports. */
  readonly outputDir: string
  /** Viewport size in CSS pixels. */
  readonly viewport?: ViewportSize | undefined
  /** Chromium executable override. */
  readonly chromePath?: string | undefined
  /** Optional multimodal judge enabled by `--judge`. */
  readonly judge?: VisionJudge | undefined
  /** Navigation and selector timeout in milliseconds. */
  readonly timeoutMs?: number | undefined
}

/**
 * Build the default landing-page scenario.
 * @param url - entry URL.
 * @returns a scenario that loads the page and observes it once.
 */
export function landingScenario(url: string): Scenario {
  return {
    name: 'Landing page',
    persona: { role: 'first-time visitor', goal: 'understand what this product does and find the next step' },
    steps: [
      { action: 'navigate', url },
      { action: 'wait', ms: 800 },
      { action: 'snapshot', label: 'landing' },
    ],
  }
}

/**
 * Execute one scenario against a real browser.
 * @param options - run inputs.
 * @returns the assembled report.
 */
export async function runQa(options: RunOptions): Promise<Report> {
  const scenario = options.scenario ?? landingScenario(options.url)
  mkdirSync(options.outputDir, { recursive: true })
  const browser = await Browser.launch({
    chromePath: options.chromePath,
    viewport: options.viewport,
    timeoutMs: options.timeoutMs,
  })
  const results: StepResult[] = []
  let finalUrl = options.url
  try {
    for (let index = 0; index < scenario.steps.length; index += 1) {
      const step = scenario.steps[index]
      if (step === undefined) continue
      const executed = await executeStep(browser, step)
      finalUrl = step.action === 'navigate' ? step.url : finalUrl
      if (step.action !== 'snapshot') {
        results.push({ index, label: executed, action: step.action, snapshot: undefined, screenshot: undefined, findings: [] })
        continue
      }
      const label = step.label ?? 'snapshot'
      const screenshotName = `step-${index}-${slugify(label)}.png`
      const screenshot = await browser.screenshot()
      writeFileSync(join(options.outputDir, screenshotName), screenshot)
      const snapshot = await collectSnapshot(browser)
      const context = { step: index, screenshot: screenshotName }
      const observed = analyzeSnapshot(snapshot, context)
      const judged = options.judge === undefined
        ? []
        : await options.judge.review({
          screenshot,
          snapshot,
          step: index,
          role: scenario.persona.role,
          goal: scenario.persona.goal,
        })
      const findings = [...observed, ...judged]
      results.push({ index, label, action: 'snapshot', snapshot, screenshot: screenshotName, findings })
    }
    if (results.every(result => result.snapshot === undefined)) {
      const screenshotName = 'step-final.png'
      const screenshot = await browser.screenshot()
      writeFileSync(join(options.outputDir, screenshotName), screenshot)
      const snapshot = await collectSnapshot(browser)
      const findings = [
        ...analyzeSnapshot(snapshot, { step: results.length, screenshot: screenshotName }),
        ...(options.judge === undefined ? [] : await options.judge.review({
          screenshot,
          snapshot,
          step: results.length,
          role: scenario.persona.role,
          goal: scenario.persona.goal,
        })),
      ]
      results.push({
        index: results.length,
        label: 'final',
        action: 'snapshot',
        snapshot,
        screenshot: screenshotName,
        findings,
      })
    }
  } finally {
    await browser.close()
  }
  const report: Report = {
    scenario: scenario.name,
    url: finalUrl,
    startedAt: new Date().toISOString(),
    steps: results,
    findings: mergeFindings(stepFindings(results)),
  }
  writeReport(options.outputDir, report)
  return report
}

/**
 * Perform one scenario action.
 * @param browser - live browser.
 * @param step - action to perform.
 * @returns the label describing what happened.
 */
async function executeStep(browser: Browser, step: ScenarioStep): Promise<string> {
  switch (step.action) {
    case 'navigate':
      await browser.navigate(step.url)
      return step.url
    case 'click':
      await browser.click(step.selector)
      return step.selector
    case 'type':
      await browser.type(step.selector, step.text)
      return `${step.selector} <- ${step.text}`
    case 'wait':
      await delay(step.ms)
      return `wait ${step.ms}ms`
    case 'scroll':
      await browser.scroll(step.direction)
      return `scroll ${step.direction}`
    case 'snapshot':
      return step.label ?? 'snapshot'
  }
}

/**
 * Collect one snapshot from the live page.
 * @param browser - live browser.
 * @returns the validated snapshot.
 */
async function collectSnapshot(browser: Browser): Promise<UiSnapshot> {
  const value = await browser.evaluate(collectorExpression())
  if (value === null || typeof value !== 'object' || !Array.isArray((value as { elements?: unknown }).elements)) {
    throw new Error('ui-qa: the page collector returned no usable snapshot')
  }
  return value as UiSnapshot
}

/**
 * Turn a label into a file-name fragment.
 * @param label - raw label.
 * @returns a lowercase hyphenated slug.
 */
function slugify(label: string): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug.length > 0 ? slug.slice(0, 40) : 'shot'
}

/**
 * Findings gathered across steps without deduplication.
 * @param report - assembled run.
 * @returns every finding in step order.
 */
export function rawFindings(report: Report): readonly Finding[] {
  return stepFindings(report.steps)
}
