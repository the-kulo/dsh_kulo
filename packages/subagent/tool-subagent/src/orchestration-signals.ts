/** Work-nature classification and structural signal derivation for orchestration. */
import type { OrchestrationTaskKind } from './orchestration.ts'

const DISCUSSION_PATTERN = new RegExp(
  '\\b(?:discuss|discussion|debate|compare options|trade-?offs?|pros and cons|design review)\\b'
  + '|讨论|辩论|方案对比|取舍', 'iu')
const TEST_PATTERN = new RegExp(
  '\\b(?:tests?|testing|specs?|coverage|regression|fixtures?)\\b'
  + '|单测|测试|回归', 'iu')
const RESEARCH_PATTERN = new RegExp(
  '\\b(?:research|investigate|survey|literature|feasibility|benchmark)\\b'
  + '|预研|调研|研究|调查|可行性', 'iu')

/**
 * Assign the work nature from the task text. Discussion and testing are
 * explicitly recognized because they change the split policy; everything else
 * is code work.
 * @param description - Short task label.
 * @param prompt - Complete task text.
 * @returns The work nature used by {@link decideOrchestration}.
 */
export function classifyWorkKind(description: string, prompt: string): OrchestrationTaskKind {
  const text = `${description} ${prompt}`
  if (DISCUSSION_PATTERN.test(text)) return 'discussion'
  if (TEST_PATTERN.test(text)) return 'test'
  if (RESEARCH_PATTERN.test(text)) return 'research'
  return 'code'
}

/** Structural snapshot of the work a task touches. */
export interface WorkspaceSignalInput {
  /** Workspace-relative paths the task touches or changes; empty means unknown. */
  readonly files: readonly string[]
  /** Whether a mechanical verifier (test/build) exists for the work. */
  readonly verifiable: boolean
}

/** Signals the split decision reads, derived from task text and structure. */
export interface DerivedOrchestrationSignals {
  readonly kind: OrchestrationTaskKind
  /** Independent module groups among the touched files. */
  readonly units: number
  /** Whether the touched files share a manifest or root-level scope. */
  readonly coupled: boolean
  readonly verifiable: boolean
}

/** Root manifests and configs whose change couples otherwise independent modules. */
const SHARED_MANIFEST = /^(?:package\.json|tsconfig[^/]*\.json|cargo\.toml|pyproject\.toml|go\.mod|pom\.xml|build\.gradle|makefile|docker-compose[^/]*\.ya?ml|\.env[^/]*)$/i

/**
 * Group one workspace-relative path by its top-level directory.
 * @param file - Workspace-relative path.
 * @returns The top-level segment, or an empty string for a root-level file.
 */
function topLevelGroup(file: string): string {
  const normalized = file.replace(/\\/g, '/').replace(/^\.\//, '')
  const index = normalized.indexOf('/')
  return index === -1 ? '' : normalized.slice(0, index)
}

/** Path-like token: at least one directory segment, letters/digits/dots/dashes. */
const PATH_PATTERN = /(?:[\w.-]+\/)+[\w.-]+/g

/** Strip trailing sentence punctuation a regex may have swallowed. */
function trimPath(token: string): string {
  return token.replace(/[.,;:!?]+$/, '')
}

/**
 * Extract workspace-relative file paths a task text mentions. This is the only
 * module signal available before the agent has explored, so the first-turn
 * decision uses it; an empty result leaves one unit.
 * @param text - Task description and prompt.
 * @returns Distinct normalized paths, in first-mention order.
 */
export function mentionedFiles(text: string): string[] {
  const seen = new Set<string>()
  for (const token of text.match(PATH_PATTERN) ?? []) {
    const path = trimPath(token)
    if (path.length > 0) seen.add(path)
  }
  return [...seen]
}

/** Whether one path looks like a test file. */
export function isTestPath(file: string): boolean {
  return /(?:^|\/)(?:__tests__|tests?|spec|specs)(?:\/|$)|[._-](?:test|spec)\.[cm]?[jt]sx?$/i.test(file)
}

/**
 * Derive the split-decision signals from the task text and the touched files.
 * Independent top-level directories count as separate units; a root manifest
 * or root-level file marks the work as coupled.
 * @param description - Short task label.
 * @param prompt - Complete task text.
 * @param input - Structural snapshot of the touched files and verifier presence.
 * @returns The derived signals.
 */
export function deriveOrchestrationSignals(
  description: string,
  prompt: string,
  input: WorkspaceSignalInput,
): DerivedOrchestrationSignals {
  const files = input.files.filter(file => file.length > 0)
  const units = Math.max(1, new Set(files.map(topLevelGroup)).size)
  const coupled = files.some(file => topLevelGroup(file) === '' || SHARED_MANIFEST.test(file))
  return { kind: classifyWorkKind(description, prompt), units, coupled, verifiable: input.verifiable }
}
