/**
 * Shared contracts for the UI QA prototype: what a browser step observes, what
 * a rule reports, and what a run produces.
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

/** Report severity, most to least urgent. */
export type Severity = 'blocker' | 'major' | 'minor' | 'nit'

/** Severity ranking used to sort and deduplicate findings. */
export const SEVERITY_ORDER: readonly Severity[] = ['blocker', 'major', 'minor', 'nit']

/** Where a finding came from. */
export type FindingSource = 'analyzer' | 'judge'

/** Rule families that map to the way a human tester describes a problem. */
export type CategoryId =
  | 'visual-hierarchy'
  | 'consistency'
  | 'spacing'
  | 'typography'
  | 'color-contrast'
  | 'interaction'
  | 'forms'
  | 'responsive'
  | 'media'
  | 'content'

/** Axis-aligned box in CSS pixels relative to the viewport. */
export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** One element's observable state, captured from computed styles and layout. */
export interface ElementSnapshot {
  /** Lowercase tag name. */
  readonly tag: string
  /** Short human-readable descriptor used as finding evidence. */
  readonly selector: string
  /** Explicit or implicit ARIA role, when one applies. */
  readonly role: string | undefined
  /** Best-effort accessible name. */
  readonly name: string | undefined
  readonly rect: Rect
  /** Curated computed-style declarations needed by rules. */
  readonly styles: Readonly<Record<string, string>>
  /** Whether a person could operate this element. */
  readonly interactive: boolean
  /** Text of descendant nodes, trimmed and whitespace-collapsed. */
  readonly text: string | undefined
  /** Text of this element's own text nodes only. */
  readonly ownText: string | undefined
  /** Selected attributes that carry intent. */
  readonly attrs: Readonly<Record<string, string>>
}

/** One image's load state and alternatives. */
export interface ImageSnapshot {
  readonly selector: string
  readonly alt: string | undefined
  readonly src: string | undefined
  readonly naturalWidth: number
  readonly naturalHeight: number
  readonly complete: boolean
}

/** One heading's level and text. */
export interface HeadingSnapshot {
  readonly level: number
  readonly text: string
}

/** The whole observable page at one step. */
export interface UiSnapshot {
  readonly url: string
  readonly title: string
  readonly lang: string | undefined
  readonly viewport: Readonly<{ width: number; height: number }>
  readonly scrollWidth: number
  readonly scrollHeight: number
  readonly hasViewportMeta: boolean
  readonly outlineSuppressedSelectors: readonly string[]
  readonly elements: readonly ElementSnapshot[]
  readonly images: readonly ImageSnapshot[]
  readonly headings: readonly HeadingSnapshot[]
}

/** Reproduction context attached to every finding. */
export interface Evidence {
  /** Zero-based scenario step index that produced the observation. */
  readonly step: number
  /** Page URL at that step. */
  readonly url: string
  /** Screenshot file name inside the report directory, when captured. */
  readonly screenshot: string | undefined
}

/** One reported product problem. */
export interface Finding {
  /** Stable rule identifier, such as `contrast.insufficient`. */
  readonly rule: string
  readonly category: CategoryId
  readonly severity: Severity
  /** Short problem statement a reviewer can triage. */
  readonly title: string
  /** Why it matters for a person using the product. */
  readonly detail: string
  /** Element descriptor the finding points at, when scoped to one element. */
  readonly element: string | undefined
  readonly source: FindingSource
  readonly evidence: Evidence
}

/** One executed scenario step and what it observed. */
export interface StepResult {
  readonly index: number
  readonly label: string
  readonly action: string
  readonly snapshot: UiSnapshot | undefined
  readonly screenshot: string | undefined
  readonly findings: readonly Finding[]
}

/** Scenario actions the runner understands. */
export type ScenarioStep =
  | { readonly action: 'navigate'; readonly url: string }
  | { readonly action: 'click'; readonly selector: string }
  | { readonly action: 'type'; readonly selector: string; readonly text: string }
  | { readonly action: 'wait'; readonly ms: number }
  | { readonly action: 'scroll'; readonly direction: 'down' | 'up' | 'bottom' }
  | { readonly action: 'snapshot'; readonly label?: string }

/** A persona plus an ordered exploration script. */
export interface Scenario {
  readonly name: string
  /** Who is using the product and what they are trying to do. */
  readonly persona: { readonly role: string; readonly goal: string }
  readonly steps: readonly ScenarioStep[]
}

/** Aggregated run output. */
export interface Report {
  readonly scenario: string
  readonly url: string
  readonly startedAt: string
  readonly steps: readonly StepResult[]
  readonly findings: readonly Finding[]
}
