/**
 * Report assembly: deduplicate findings across steps, rank them, and render
 * JSON plus a reviewer-facing Markdown document.
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { outranks, severityRank } from './rubric.ts'
import type { Finding, Report, Severity, StepResult } from './types.ts'

/** Finding counts by severity. */
export type SeverityCounts = Readonly<Record<Severity, number>>

/**
 * Deduplicate findings by rule and element, keeping the most severe sighting.
 * @param findings - findings gathered across every step.
 * @returns findings unique by rule and element, ranked for a reviewer.
 */
export function mergeFindings(findings: readonly Finding[]): readonly Finding[] {
  const best = new Map<string, Finding>()
  const order: string[] = []
  for (const item of findings) {
    const key = `${item.rule}\u0000${item.element ?? ''}`
    const current = best.get(key)
    if (current === undefined) {
      best.set(key, item)
      order.push(key)
      continue
    }
    if (outranks(item.severity, current.severity)) best.set(key, item)
  }
  return order
    .map(key => best.get(key))
    .filter((item): item is Finding => item !== undefined)
    .sort((left, right) => {
      const bySeverity = severityRank(left.severity) - severityRank(right.severity)
      if (bySeverity !== 0) return bySeverity
      const byCategory = left.category.localeCompare(right.category)
      if (byCategory !== 0) return byCategory
      const byRule = left.rule.localeCompare(right.rule)
      if (byRule !== 0) return byRule
      return (left.element ?? '').localeCompare(right.element ?? '')
    })
}

/**
 * Count findings by severity.
 * @param findings - merged findings.
 * @returns counts for every severity.
 */
export function countBySeverity(findings: readonly Finding[]): SeverityCounts {
  const counts: Record<Severity, number> = { blocker: 0, major: 0, minor: 0, nit: 0 }
  for (const item of findings) counts[item.severity] += 1
  return counts
}

/**
 * Render the human-readable report.
 * @param report - assembled run.
 * @returns Markdown text.
 */
export function renderMarkdown(report: Report): string {
  const counts = countBySeverity(report.findings)
  const lines: string[] = [
    `# UI QA report: ${report.scenario}`,
    '',
    `- Target: ${report.url}`,
    `- Started: ${report.startedAt}`,
    `- Steps observed: ${report.steps.length}`,
    `- Findings: ${counts['blocker']} blocker, ${counts['major']} major, ${counts['minor']} minor, ${counts['nit']} nit`,
    '',
  ]
  if (report.findings.length === 0) {
    lines.push('No observable problems were found by the enabled rules.', '')
  }
  for (const item of report.findings) {
    lines.push(`## [${item.severity}] ${item.title}`)
    lines.push('')
    lines.push(`- Rule: \`${item.rule}\``)
    lines.push(`- Category: ${item.category}`)
    if (item.element !== undefined) lines.push(`- Element: ${item.element}`)
    lines.push(`- Source: ${item.source}`)
    lines.push(`- Seen at step ${item.evidence.step}${item.evidence.screenshot === undefined ? '' : ` (${item.evidence.screenshot})`}`)
    lines.push('')
    lines.push(item.detail)
    lines.push('')
  }
  lines.push('## Steps')
  lines.push('')
  lines.push('| step | action | label | screenshot | findings |')
  lines.push('| --- | --- | --- | --- | --- |')
  for (const step of report.steps) {
    lines.push(`| ${step.index} | ${step.action} | ${step.label} | ${step.screenshot ?? ''} | ${step.findings.length} |`)
  }
  lines.push('')
  return lines.join('\n')
}

/**
 * Write the JSON and Markdown reports into a directory.
 * @param outputDir - destination directory, created when absent.
 * @param report - assembled run.
 * @returns the two written file paths.
 */
export function writeReport(outputDir: string, report: Report): { readonly jsonFile: string; readonly markdownFile: string } {
  mkdirSync(outputDir, { recursive: true })
  const jsonFile = join(outputDir, 'report.json')
  const markdownFile = join(outputDir, 'report.md')
  writeFileSync(jsonFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  writeFileSync(markdownFile, renderMarkdown(report), 'utf8')
  return { jsonFile, markdownFile }
}

/**
 * Flatten step findings into one list.
 * @param steps - executed steps.
 * @returns every finding in step order.
 */
export function stepFindings(steps: readonly StepResult[]): readonly Finding[] {
  return steps.flatMap(step => step.findings)
}
