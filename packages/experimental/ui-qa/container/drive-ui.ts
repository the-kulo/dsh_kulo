/**
 * UI exploration driver for the container image.
 *
 * Walks a live dsh Web GUI: a screenshot plus a snapshot and deterministic-rule
 * findings at every step, so a reviewer sees the same screens the rules judged.
 * Scenarios live beside this file in `scenarios/`.
 *
 * A scenario is `{ name, steps }`, and each step is one action:
 *   navigate <url>                          go to a URL
 *   click <css selector>                    click the first match
 *   clickText <visible or accessible name>  click the deepest matching element
 *   type <css selector> <text>              focus and replace a control's text
 *   wait <ms>                               pause
 *   scroll down|up|bottom                   scroll the page
 *   viewport <width> <height>               resize the emulated viewport
 *   snapshot [label]                        capture screenshot, snapshot, findings
 * `navigate` reads its URL from `text`; the entry URL comes from `--url`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Browser } from '../src/browser.ts'
import { collectorExpression } from '../src/collector.ts'
import { analyzeSnapshot } from '../src/analyzers.ts'
import type { Finding, UiSnapshot } from '../src/types.ts'

/** One exploration step. */
interface Step {
  readonly action: 'navigate' | 'click' | 'clickText' | 'type' | 'wait' | 'scroll' | 'viewport' | 'snapshot'
  readonly selector?: string
  readonly text?: string
  readonly ms?: number
  readonly direction?: 'down' | 'up' | 'bottom'
  readonly width?: number
  readonly height?: number
  readonly label?: string
}

/** Parsed command line. */
interface Options {
  readonly url: string
  readonly out: string
  readonly scenario: string
  readonly viewport: { width: number; height: number }
}

/** Read command line arguments. */
function parseArgs(argv: readonly string[]): Options {
  const options: Options = { url: '', out: '', scenario: '', viewport: { width: 1440, height: 900 } }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    const value = () => {
      const next = argv[index + 1]
      if (next === undefined || next.startsWith('--')) throw new Error(`${token} needs a value`)
      index += 1
      return next
    }
    switch (token) {
      case '--url': options.url = value(); break
      case '--out': options.out = value(); break
      case '--scenario': options.scenario = value(); break
      case '--viewport': {
        const match = /^(\d{2,5})x(\d{2,5})$/.exec(value())
        if (match === null) throw new Error(`--viewport expects WxH, got "${value()}"`)
        options.viewport = { width: Number(match[1]), height: Number(match[2]) }
        break
      }
      default: throw new Error(`unknown option "${token}"`)
    }
  }
  if (options.url === '' || options.out === '' || options.scenario === '') throw new Error('--url, --out, and --scenario are required')
  return options
}

/** Click the deepest element whose visible or accessible name equals the target. */
function clickByText(text: string): string {
  const expression = `(() => {
    const target = ${JSON.stringify(text)}
    const names = element => [
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
      element.textContent || '',
    ].map(value => (value || '').replace(/\\s+/g, ' ').trim())
    const matches = Array.from(document.querySelectorAll('*'))
      .filter(element => names(element).indexOf(target) !== -1)
    if (matches.length === 0) {
      const near = Array.from(document.querySelectorAll('button, a, [role="button"], input'))
        .map(element => names(element)[0] || names(element)[2]).filter(Boolean).slice(0, 30)
      return 'missing: ' + JSON.stringify(near)
    }
    matches.sort((left, right) => left.querySelectorAll('*').length - right.querySelectorAll('*').length)
    matches[0].click()
    return 'clicked'
  })()`
  return expression
}

/** One recorded step. */
interface Recorded {
  readonly label: string
  readonly action: string
  readonly screenshot: string | undefined
  readonly snapshot: UiSnapshot | undefined
  readonly findings: readonly Finding[]
}

/** Main. */
async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2))
  const scenario = JSON.parse(readFileSync(options.scenario, 'utf8')) as { readonly name: string; readonly steps: readonly Step[] }
  mkdirSync(options.out, { recursive: true })
  const browser = await Browser.launch({ viewport: options.viewport, timeoutMs: 30_000 })
  const recorded: Recorded[] = []
  const all: Finding[] = []
  try {
    await browser.navigate(options.url)
    for (let index = 0; index < scenario.steps.length; index += 1) {
      const step = scenario.steps[index]
      if (step === undefined) continue
      let screenshot: string | undefined
      let snapshot: UiSnapshot | undefined
      let findings: readonly Finding[] = []
      switch (step.action) {
        case 'navigate':
          await browser.navigate(String(step.text ?? options.url))
          break
        case 'click':
          try {
            await browser.click(String(step.selector))
          } catch {
            process.stdout.write(`  ! click missed "${String(step.selector)}"\n`)
          }
          break
        case 'clickText': {
          const result = await browser.evaluate(clickByText(String(step.text)))
          if (result !== 'clicked') process.stdout.write(`  ! clickText missed "${String(step.text)}": ${String(result)}\n`)
          break
        }
        case 'type':
          await browser.type(String(step.selector), String(step.text))
          break
        case 'wait':
          await new Promise(resolve => setTimeout(resolve, step.ms ?? 500))
          break
        case 'scroll':
          await browser.scroll(step.direction ?? 'down')
          break
        case 'viewport':
          await browser.setViewport({ width: step.width ?? 1440, height: step.height ?? 900 })
          break
        case 'snapshot': {
          const label = step.label ?? `step-${index}`
          screenshot = `${label}.png`
          const png = await browser.screenshot()
          writeFileSync(join(options.out, screenshot), png)
          const value = await browser.evaluate(collectorExpression()) as UiSnapshot
          snapshot = value
          findings = analyzeSnapshot(value, { step: index, screenshot })
          all.push(...findings)
          break
        }
        default:
          throw new Error(`unknown action "${step.action}"`)
      }
      recorded.push({ label: step.label ?? `step-${index}`, action: step.action, screenshot, snapshot, findings })
      process.stdout.write(`step ${index} ${step.action}${step.label ? ` (${step.label})` : ''}: ${findings.length} findings\n`)
    }
  } finally {
    await browser.close()
  }
  const report = { scenario: scenario.name, steps: recorded, findings: all }
  writeFileSync(join(options.out, 'drive-report.json'), JSON.stringify(report, null, 2))
  const lines: string[] = [`# UI drive: ${scenario.name}`, '']
  for (const item of recorded) {
    lines.push(`## ${item.label} (${item.action})`)
    if (item.screenshot !== undefined) lines.push(`screenshot: ${item.screenshot}`)
    for (const finding of item.findings) {
      lines.push(`- [${finding.severity}] ${finding.rule}: ${finding.title}${finding.element ? ` — ${finding.element}` : ''}`)
    }
    lines.push('')
  }
  writeFileSync(join(options.out, 'drive-report.md'), lines.join('\n'))
  process.stdout.write(`findings: ${all.length}\nreport: ${options.out}/drive-report.md\n`)
}

await main()
