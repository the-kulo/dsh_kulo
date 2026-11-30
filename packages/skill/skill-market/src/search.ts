/** In-memory text selection over one skill index document. */
import type { SkillIndex, SkillIndexEntry } from '@deepseek-ai/dsh-skill-market-index'

/** Largest page `search` returns. */
export const MAX_LIMIT = 100

/**
 * Select skills of one index by query.
 * @param index - the validated document.
 * @param query - text, label filter, and result order.
 * @returns matching skills in the requested order.
 */
export function selectSkills(
  index: SkillIndex,
  query: { readonly text?: string; readonly label?: string; readonly sort: { readonly kind: 'index' | 'relevance' } },
): SkillIndexEntry[] {
  const words = query.text?.toLowerCase().split(/\s+/u).filter(word => word.length > 0) ?? []
  const matches = index.skills.filter((skill) => {
    if (query.label !== undefined && !skill.labels.includes(query.label)) return false
    if (words.length === 0) return true
    const haystack = haystackOf(skill)
    return words.every(word => haystack.includes(word))
  })
  if (query.sort.kind === 'index' || words.length === 0) return matches
  return matches
    .map((skill, position) => ({ skill, position, score: scoreOf(skill, words) }))
    .sort((left, right) => right.score - left.score || left.position - right.position)
    .map(entry => entry.skill)
}

function haystackOf(skill: SkillIndexEntry): string {
  return [
    skill.name,
    ...skill.keywords,
    ...skill.labels,
    ...textValues(skill.title),
    ...textValues(skill.description),
    ...textValues(skill.whenToUse),
  ].join('\n')
    .toLowerCase()
}

function scoreOf(skill: SkillIndexEntry, words: readonly string[]): number {
  const name = skill.name.toLowerCase()
  let score = 0
  for (const word of words) {
    if (name.includes(word)) score += 4
    if (skill.keywords.some(keyword => keyword.toLowerCase().includes(word))) score += 2
    if (skill.labels.some(label => label.toLowerCase().includes(word))) score += 1
    if (textValues(skill.description).some(text => text.toLowerCase().includes(word))) score += 1
    if (textValues(skill.title).some(text => text.toLowerCase().includes(word))) score += 2
    if (textValues(skill.whenToUse).some(text => text.toLowerCase().includes(word))) score += 1
  }
  return score
}

function textValues(value: string | Readonly<Record<string, string>> | undefined): readonly string[] {
  if (value === undefined) return []
  return typeof value === 'string' ? [value] : Object.values(value)
}
