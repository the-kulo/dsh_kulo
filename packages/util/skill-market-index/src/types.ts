/**
 * Validated skill market index records.
 * @module @deepseek-ai/dsh-skill-market-index/types
 */

import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'

/** A market-declared label: an opaque id's display title. */
export interface SkillIndexDeclaration {
  readonly title: LocalizedText
}

/** Market-defined declarations; absent groups are empty records. */
export interface SkillIndexMetadata {
  readonly labels: Readonly<Record<string, SkillIndexDeclaration>>
}

/** One downloadable file of a skill, addressed inside the skill directory. */
export interface SkillIndexFile {
  /** `/`-separated path relative to the skill directory; `SKILL.md` is required. */
  readonly path: string
  /** Absolute http(s) URL of the file; a relative index reference is already resolved against the index URL. */
  readonly url: string
}

/** One installable skill and the files that make up its directory. */
export interface SkillIndexEntry {
  /** Kebab-case skill name, unique within its index. */
  readonly name: string
  readonly title?: LocalizedText
  readonly description: LocalizedText
  readonly whenToUse?: LocalizedText
  /** Free-form strings used for search; absent input becomes an empty array. */
  readonly keywords: readonly string[]
  /** Declared label ids; absent input becomes an empty array. */
  readonly labels: readonly string[]
  /** Non-empty file list whose paths include `SKILL.md`. */
  readonly files: readonly SkillIndexFile[]
}

/** One validated format-1 index; members the format does not define are dropped. */
export interface SkillIndex {
  readonly format: 1
  readonly title: LocalizedText
  readonly description?: LocalizedText
  readonly metadata: SkillIndexMetadata
  /** Skills in the index's default order. */
  readonly skills: readonly SkillIndexEntry[]
}
