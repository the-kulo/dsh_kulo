/**
 * Public surface of the UI QA prototype.
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

export { analyzeSnapshot, contrastRatio, parseCssColor, ruleIds } from './analyzers.ts'
export type { AnalyzeContext } from './analyzers.ts'
export { Browser, resolveChromePath } from './browser.ts'
export type { BrowserOptions, ViewportSize } from './browser.ts'
export { collectorExpression, collectorSource, PAGE_SNAPSHOT_SOURCE } from './collector.ts'
export { VisionJudge, visionJudgeFromEnv, parseFindings } from './judge.ts'
export type { ReviewRequest, VisionFinding, VisionJudgeOptions } from './judge.ts'
export { CATEGORIES, category, outranks, severityRank } from './rubric.ts'
export type { Category } from './rubric.ts'
export { countBySeverity, mergeFindings, renderMarkdown, stepFindings, writeReport } from './report.ts'
export type { SeverityCounts } from './report.ts'
export { landingScenario, rawFindings, runQa } from './runner.ts'
export type { RunOptions } from './runner.ts'
export { SEVERITY_ORDER } from './types.ts'
export type {
  CategoryId,
  ElementSnapshot,
  Evidence,
  Finding,
  FindingSource,
  HeadingSnapshot,
  ImageSnapshot,
  Rect,
  Report,
  Scenario,
  ScenarioStep,
  Severity,
  StepResult,
  UiSnapshot,
} from './types.ts'
