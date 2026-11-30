/**
 * Command line entry point for the UI QA prototype.
 *
 * Run from a checkout with tsx:
 *   node --import tsx/esm packages/experimental/ui-qa/src/cli.ts --url <url>
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

import { readFileSync } from 'node:fs'
import { resolveChromePath, type ViewportSize } from './browser.ts'
import { visionJudgeFromEnv } from './judge.ts'
import { countBySeverity } from './report.ts'
import { landingScenario, runQa } from './runner.ts'
import type { Scenario } from './types.ts'

/** Parsed command line. */
interface CliOptions {
  url: string | undefined
  scenarioPath: string | undefined
  outputDir: string
  viewport: ViewportSize | undefined
  chromePath: string | undefined
  judge: boolean
  failOnBlocker: boolean
  timeoutMs: number | undefined
}

const USAGE = `ui-qa: explore a product in headless Chrome and report human-perspective UI problems

Usage:
  node --import tsx/esm packages/experimental/ui-qa/src/cli.ts --url <url> [options]

Options:
  --url <url>            entry URL, or a local file path (default scenario)
  --scenario <path>      JSON exploration script; defaults to a landing-page pass
  --out <dir>            report directory (default: ./ui-qa-report)
  --viewport <WxH>       CSS pixel viewport, for example 1280x800 or 390x844
  --chrome-path <path>   Chromium-family executable
  --judge                also review each screen with the configured vision model
  --fail-on-blocker      exit 1 when any blocker is reported
  --timeout-ms <n>       navigation and selector timeout (default: 20000)

Vision judge environment:
  UIQA_LLM_BASE_URL, UIQA_LLM_API_KEY, UIQA_LLM_MODEL

Examples:
  node --import tsx/esm packages/experimental/ui-qa/src/cli.ts --url ./packages/experimental/ui-qa/fixtures/defective.html
  node --import tsx/esm packages/experimental/ui-qa/src/cli.ts --url https://example.com --scenario ./my-scenario.json --viewport 390x844
`

/**
 * Read command line arguments.
 * @param argv - arguments after the script name.
 * @returns parsed options.
 */
function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    url: undefined,
    scenarioPath: undefined,
    outputDir: 'ui-qa-report',
    viewport: undefined,
    chromePath: undefined,
    judge: false,
    failOnBlocker: false,
    timeoutMs: undefined,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    const value = () => {
      const next = argv[index + 1]
      if (next === undefined || next.startsWith('--')) throw new Error(`${token} needs a value`)
      index += 1
      return next
    }
    switch (token) {
      case '-h':
      case '--help':
        process.stdout.write(USAGE)
        process.exit(0)
      case '--url':
        options.url = value()
        break
      case '--scenario':
        options.scenarioPath = value()
        break
      case '--out':
        options.outputDir = value()
        break
      case '--viewport': {
        const raw = value()
        const match = /^(\d{2,5})x(\d{2,5})$/.exec(raw)
        if (match === null) throw new Error(`--viewport expects WxH, got "${raw}"`)
        options.viewport = { width: Number(match[1]), height: Number(match[2]) }
        break
      }
      case '--chrome-path':
        options.chromePath = value()
        break
      case '--judge':
        options.judge = true
        break
      case '--fail-on-blocker':
        options.failOnBlocker = true
        break
      case '--timeout-ms':
        options.timeoutMs = Number(value())
        break
      default:
        throw new Error(`unknown option "${token}"`)
    }
  }
  if (options.url === undefined) throw new Error('--url is required')
  return options
}

/**
 * Load a scenario document.
 * @param path - JSON file path.
 * @returns the scenario.
 */
function loadScenario(path: string): Scenario {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Scenario
  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.steps)) {
    throw new Error(`"${path}" is not a scenario document`)
  }
  return parsed
}

/**
 * Run one QA pass.
 * @param argv - arguments after the script name.
 */
async function main(argv: readonly string[]): Promise<void> {
  let options: CliOptions
  try {
    options = parseArgs(argv)
  } catch (error) {
    process.stderr.write(`ui-qa: ${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`)
    process.exit(2)
  }
  const scenario = options.scenarioPath === undefined ? landingScenario(options.url ?? '') : loadScenario(options.scenarioPath)
  const judge = options.judge ? visionJudgeFromEnv() : undefined
  if (options.judge && judge === undefined) {
    process.stderr.write('ui-qa: --judge needs UIQA_LLM_BASE_URL, UIQA_LLM_API_KEY, and UIQA_LLM_MODEL\n')
    process.exit(2)
  }
  try {
    const report = await runQa({
      url: options.url ?? '',
      scenario,
      outputDir: options.outputDir,
      viewport: options.viewport,
      chromePath: options.chromePath ?? resolveChromePath_safe(),
      judge,
      timeoutMs: options.timeoutMs,
    })
    const counts = countBySeverity(report.findings)
    process.stdout.write(`ui-qa: ${report.scenario}\n`)
    process.stdout.write(`  steps observed: ${report.steps.length}\n`)
    process.stdout.write(`  findings: ${counts['blocker']} blocker, ${counts['major']} major, ${counts['minor']} minor, ${counts['nit']} nit\n`)
    for (const item of report.findings.slice(0, 10)) {
      process.stdout.write(`  [${item.severity}] ${item.title}${item.element === undefined ? '' : ` (${item.element})`}\n`)
    }
    process.stdout.write(`  report: ${options.outputDir}/report.md\n`)
    if (options.failOnBlocker && counts['blocker'] > 0) process.exit(1)
  } catch (error) {
    process.stderr.write(`ui-qa: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
    process.exit(1)
  }
}

/**
 * Resolve a Chrome path without throwing during argument validation.
 * @returns the resolved path, or undefined when none is installed.
 */
function resolveChromePath_safe(): string | undefined {
  try {
    return resolveChromePath(undefined)
  } catch {
    return undefined
  }
}

await main(process.argv.slice(2))
