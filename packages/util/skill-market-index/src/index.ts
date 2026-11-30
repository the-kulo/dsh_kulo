/**
 * Skill market index format 1: JSON validation and relative file reference resolution.
 * The format is defined by the skill market index format Agent Note; readers share this validator.
 * @module @deepseek-ai/dsh-skill-market-index
 */

import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type {
  SkillIndex, SkillIndexDeclaration, SkillIndexEntry, SkillIndexFile, SkillIndexMetadata,
} from './types.ts'

export type * from './types.ts'

/** Kebab-case skill name grammar shared with `@deepseek-ai/dsh-skill`. */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const LANGUAGE_ID = /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/u
const PATH_SEGMENT = /^[A-Za-z0-9._@+-]+$/u

type Json = Record<string, unknown>

function fail(path: string, reason: string): never {
  throw new SkillIndexError(path, reason)
}

function objectAt(value: unknown, path: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'must be an object')
  return value as Json
}

function stringAt(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(path, 'must be a string with a non-whitespace character')
  return value
}

function optional<T>(object: Json, key: string, path: string, read: (value: unknown, path: string) => T): T | undefined {
  return Object.hasOwn(object, key) ? read(object[key], `${path}.${key}`) : undefined
}

function localizedText(value: unknown, path: string): LocalizedText {
  if (typeof value === 'string') return stringAt(value, path)
  const object = objectAt(value, path)
  const text: Record<string, string> = {}
  for (const [language, member] of Object.entries(object)) {
    if (!LANGUAGE_ID.test(language)) fail(`${path}.${language}`, 'must be keyed by a lowercase language id')
    own(text, language, stringAt(member, `${path}.${language}`))
  }
  if (!Object.hasOwn(text, 'en')) fail(path, 'must contain en')
  return text as LocalizedText
}

/** Define an own enumerable member, so an id such as `__proto__` stays an ordinary key. */
function own<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, { value, enumerable: true, writable: true, configurable: true })
}

function declarations(value: unknown, path: string): Record<string, SkillIndexDeclaration> {
  const result: Record<string, SkillIndexDeclaration> = {}
  for (const [id, member] of Object.entries(objectAt(value, path))) {
    if (id === '') fail(path, 'must not declare an empty id')
    const object = objectAt(member, `${path}.${id}`)
    own(result, id, { title: localizedText(object.title, `${path}.${id}.title`) })
  }
  return result
}

function declaredId(value: unknown, path: string, declared: Readonly<Record<string, unknown>>): string {
  const id = stringAt(value, path)
  if (!Object.hasOwn(declared, id)) fail(path, `references undeclared id ${JSON.stringify(id)}`)
  return id
}

function keywords(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) fail(path, 'must be an array')
  const seen = new Set<string>()
  return value.map((keyword, position) => {
    const at = `${path}[${String(position)}]`
    const text = stringAt(keyword, at)
    if (seen.has(text)) fail(at, 'must not repeat a keyword')
    seen.add(text)
    return text
  })
}

function fileUrl(value: unknown, path: string, indexUrl: URL): string {
  const text = stringAt(value, path)
  let url: URL
  try {
    url = new URL(text, indexUrl)
  } catch {
    // Unresolvable reference: report the rule instead of the parser message.
    fail(path, 'must be a URL reference')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') fail(path, 'must use https: or http:')
  if (url.username !== '' || url.password !== '') fail(path, 'must not contain credentials')
  return url.href
}

function filePath(value: unknown, path: string): string {
  const text = stringAt(value, path)
  if (text.startsWith('/') || text.endsWith('/')) fail(path, 'must be a relative directory path')
  const segments = text.split('/')
  if (segments.some(segment => segment === '.' || segment === '..' || !PATH_SEGMENT.test(segment))) {
    fail(path, 'must be a relative path of letters, digits, and ._@+- segments without . or ..')
  }
  return text
}

function file(value: unknown, path: string, indexUrl: URL): SkillIndexFile {
  const object = objectAt(value, path)
  return { path: filePath(object.path, `${path}.path`), url: fileUrl(object.url, `${path}.url`, indexUrl) }
}

function files(value: unknown, path: string, indexUrl: URL): SkillIndexFile[] {
  if (!Array.isArray(value) || value.length === 0) fail(path, 'must be a non-empty array')
  const parsed = value.map((member, position) => file(member, `${path}[${String(position)}]`, indexUrl))
  const paths = new Set<string>()
  for (const member of parsed) {
    if (paths.has(member.path)) fail(path, `duplicates the file path ${JSON.stringify(member.path)}`)
    paths.add(member.path)
  }
  if (!paths.has('SKILL.md')) fail(path, 'must list SKILL.md')
  return parsed
}

function entry(value: unknown, path: string, index: SkillIndexMetadata, indexUrl: URL): SkillIndexEntry {
  const object = objectAt(value, path)
  const name = stringAt(object.name, `${path}.name`)
  if (!SKILL_NAME.test(name)) fail(`${path}.name`, 'must be a valid kebab-case skill name')
  const title = optional(object, 'title', path, localizedText)
  const description = localizedText(object.description, `${path}.description`)
  const whenToUse = optional(object, 'whenToUse', path, localizedText)
  const words = optional(object, 'keywords', path, keywords) ?? []
  const labels = optional(object, 'labels', path, (member, at) => {
    if (!Array.isArray(member)) fail(at, 'must be an array')
    const ids = member.map((label, position) => declaredId(label, `${at}[${String(position)}]`, index.labels))
    if (new Set(ids).size !== ids.length) fail(at, 'must not repeat a label')
    return ids
  }) ?? []
  return {
    name,
    ...title === undefined ? {} : { title },
    description,
    ...whenToUse === undefined ? {} : { whenToUse },
    keywords: words,
    labels,
    files: files(object.files, `${path}.files`, indexUrl),
  }
}

/**
 * Validate a parsed format-1 index. Members the format does not define are ignored and dropped.
 * @param value - the parsed JSON document.
 * @param indexUrl - absolute URL the index was read from; relative file references resolve against it.
 * @returns the validated index with absent metadata groups filled with empty values.
 * @throws {SkillIndexError} for the first violated rule.
 */
export function parseSkillIndex(value: unknown, indexUrl: string): SkillIndex {
  if (!URL.canParse(indexUrl)) fail('$', `index URL ${JSON.stringify(indexUrl)} must be an absolute URL`)
  const base = new URL(indexUrl)
  const object = objectAt(value, '$')
  if (object.format !== 1) fail('$.format', 'must be 1')
  const metadataObject = object.metadata === undefined ? {} : objectAt(object.metadata, '$.metadata')
  const metadata: SkillIndexMetadata = {
    labels: optional(metadataObject, 'labels', '$.metadata', declarations) ?? {},
  }
  if (!Array.isArray(object.skills)) fail('$.skills', 'must be an array')
  const names = new Set<string>()
  const skills = object.skills.map((member, position) => {
    const parsed = entry(member, `$.skills[${String(position)}]`, metadata, base)
    if (names.has(parsed.name)) fail(`$.skills[${String(position)}].name`, `duplicates ${parsed.name}`)
    names.add(parsed.name)
    return parsed
  })
  const title = localizedText(object.title, '$.title')
  const description = optional(object, 'description', '$', localizedText)
  return { format: 1, title, ...description === undefined ? {} : { description }, metadata, skills }
}

/** An index that violates format 1; `path` is the JSON path of the offending value. */
export class SkillIndexError extends Error {
  /**
   * @param path - JSON path of the offending value.
   * @param reason - the violated rule.
   */
  constructor(readonly path: string, readonly reason: string) {
    super(`${path} ${reason}`)
    this.name = 'SkillIndexError'
  }
}
