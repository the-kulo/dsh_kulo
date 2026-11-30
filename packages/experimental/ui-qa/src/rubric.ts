/**
 * The human-perspective rubric: each category states the question a person
 * implicitly asks while using the product, so a finding explains its impact
 * rather than only its measurement.
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

import type { CategoryId, Severity } from './types.ts'

/** One rubric category and the human question behind it. */
export interface Category {
  readonly id: CategoryId
  readonly title: string
  /** What a first-time user notices in this category. */
  readonly question: string
}

/** Rubric categories in report order. */
export const CATEGORIES: readonly Category[] = [
  {
    id: 'visual-hierarchy',
    title: 'Visual hierarchy',
    question: 'Can I tell what matters most and what to do next?',
  },
  {
    id: 'consistency',
    title: 'Consistency',
    question: 'Do similar things look and behave the same everywhere?',
  },
  {
    id: 'spacing',
    title: 'Spacing and alignment',
    question: 'Does everything line up on a shared rhythm?',
  },
  {
    id: 'typography',
    title: 'Typography',
    question: 'Is the text comfortable to read at a glance?',
  },
  {
    id: 'color-contrast',
    title: 'Color and contrast',
    question: 'Can I read this in bright light, at night, or with weak eyes?',
  },
  {
    id: 'interaction',
    title: 'Interaction habits',
    question: 'Does it respond the way I expect from every other app?',
  },
  {
    id: 'forms',
    title: 'Forms and input',
    question: 'Do I know what to type, and will I be told what went wrong?',
  },
  {
    id: 'responsive',
    title: 'Responsive behavior',
    question: 'Does it still work when the window or screen changes?',
  },
  {
    id: 'media',
    title: 'Images and media',
    question: 'Do pictures load, and does the layout survive a failure?',
  },
  {
    id: 'content',
    title: 'Content clarity',
    question: 'Is the words-and-structure layer understandable?',
  },
]

const BY_ID: ReadonlyMap<CategoryId, Category> = new Map(CATEGORIES.map(category => [category.id, category]))

/**
 * Look up one rubric category.
 * @param id - category identifier.
 * @returns the category, or undefined for an unknown identifier.
 */
export function category(id: CategoryId): Category | undefined {
  return BY_ID.get(id)
}

/** Ordering rank of one severity; lower sorts first. */
export function severityRank(severity: Severity): number {
  return SEVERITY_RANK[severity]
}

const SEVERITY_RANK: Readonly<Record<Severity, number>> = {
  blocker: 0,
  major: 1,
  minor: 2,
  nit: 3,
}

/** Whether one severity outranks another for deduplication. */
export function outranks(left: Severity, right: Severity): boolean {
  return severityRank(left) < severityRank(right)
}
