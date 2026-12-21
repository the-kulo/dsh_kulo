/**
 * Skill document frontmatter: the same grammar `@deepseek-ai/dsh-skill-filesystem` reads, plus the
 * invocation rewrite Settings writes back. Keeping one parser here means an installed file that this
 * service accepts is a file the provider loads.
 */
import { isSkillName, type SkillInvocationPolicy } from '@deepseek-ai/dsh-skill'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import type { InvocationChange, SkillDocumentChange } from './types.ts'

/** The frontmatter block of one skill document. */
export interface SkillFrontmatter {
  readonly data: Record<string, unknown>
  /** Text between the opening and closing `---` lines. */
  readonly yamlStart: number
  readonly yamlEnd: number
}

/** A validated skill document. */
export interface ValidatedSkillDocument {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly invocation: SkillInvocationPolicy
}

/** Why a document cannot be read as a skill; `reason` is a stable machine token. */
export type SkillDocumentFailure = { readonly ok: false; readonly reason: string } | { readonly ok: true; readonly value: ValidatedSkillDocument }

const INVOCATION_KEYS = /^(?:disable-model-invocation|user-invocable):/u

/**
 * Read one document's frontmatter block, or undefined when it has none.
 * @param text - the whole SKILL.md text.
 * @returns the parsed block boundaries, or undefined for a missing or unterminated block.
 */
export function readFrontmatter(text: string): SkillFrontmatter | undefined {
  const firstLineEnd = text.indexOf('\n')
  if (firstLineEnd < 0) return undefined
  if (text.slice(0, firstLineEnd).replace(/\r$/, '') !== '---') return undefined
  const start = firstLineEnd + 1
  let lineStart = start
  while (lineStart <= text.length) {
    const nextNewline = text.indexOf('\n', lineStart)
    const lineEnd = nextNewline < 0 ? text.length : nextNewline
    if (text.slice(lineStart, lineEnd).replace(/\r$/, '') === '---') {
      return { data: parseYamlBlock(text.slice(start, lineStart)), yamlStart: start, yamlEnd: lineStart }
    }
    if (nextNewline < 0) return undefined
    lineStart = nextNewline + 1
  }
  return undefined
}

function parseYamlBlock(block: string): Record<string, unknown> {
  const parsed: unknown = parseYaml(block)
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
}

/**
 * Validate a downloaded SKILL.md body with the provider's grammar.
 * @param text - the whole SKILL.md text.
 * @param expectedName - the index's skill name; the document must agree with it.
 * @returns the validated document, or the rule the document violated.
 */
export function validateSkillDocument(text: string, expectedName: string): SkillDocumentFailure {
  const frontmatter = readFrontmatter(text)
  if (frontmatter === undefined) return { ok: false, reason: 'frontmatter-missing' }
  const { data } = frontmatter
  const name = stringField(data, 'name')
  const description = stringField(data, 'description')
  if (name === undefined || description === undefined) return { ok: false, reason: 'frontmatter-fields' }
  if (!isSkillName(name)) return { ok: false, reason: 'invalid-name' }
  if (name !== expectedName) return { ok: false, reason: 'name-mismatch' }
  let invocation: SkillInvocationPolicy
  try {
    invocation = parseInvocationPolicy(data)
  } catch (error) {
    return { ok: false, reason: error instanceof TypeError ? 'invocation-type' : 'invocation-field' }
  }
  return {
    ok: true,
    value: { name, description, ...optionalString(data, 'whenToUse'), invocation },
  }
}

/**
 * Apply one invocation change to a skill document, leaving every other byte in place.
 * @param text - the whole SKILL.md text.
 * @param change - model and user invocation flags; omission keeps the current value.
 * @returns the rewritten document.
 * @throws {Error} when the document has no frontmatter block to edit.
 */
export function withInvocation(text: string, change: InvocationChange): string {
  const frontmatter = readFrontmatter(text)
  if (frontmatter === undefined) throw new Error('skill document has no frontmatter block')
  let invocation = parseInvocationPolicy(frontmatter.data)
  invocation = {
    modelInvocable: change.modelInvocable ?? invocation.modelInvocable,
    userInvocable: change.userInvocable ?? invocation.userInvocable,
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const kept = text.slice(frontmatter.yamlStart, frontmatter.yamlEnd)
    .split('\n')
    .filter(line => !INVOCATION_KEYS.test(line))
    .join('\n')
  const added: string[] = []
  if (!invocation.modelInvocable) added.push('disable-model-invocation: true')
  if (!invocation.userInvocable) added.push('user-invocable: false')
  const head = text.slice(0, frontmatter.yamlStart) + kept
  const body = text.slice(frontmatter.yamlEnd)
  const suffix = added.length === 0 ? '' : `${added.join(eol)}${eol}`
  return `${head.endsWith('\n') || head.length === 0 ? head : `${head}\n`}${suffix}${body}`
}

/** One skill document split into its frontmatter data and its Markdown body. */
export interface SplitSkillDocument {
  readonly data: Record<string, unknown>
  readonly body: string
}

/**
 * Split one skill document into its frontmatter data and body.
 * @param text - the whole SKILL.md text.
 * @returns the parsed frontmatter and the body after the closing `---`, or undefined without a frontmatter block.
 */
export function splitSkillDocument(text: string): SplitSkillDocument | undefined {
  const frontmatter = readFrontmatter(text)
  if (frontmatter === undefined) return undefined
  const closingNewline = text.indexOf('\n', frontmatter.yamlEnd)
  return { data: frontmatter.data, body: text.slice(closingNewline < 0 ? text.length : closingNewline + 1) }
}

/**
 * Render one skill document from frontmatter data and a body.
 * @param data - frontmatter fields, serialized as YAML.
 * @param body - Markdown body without frontmatter; trailing whitespace is normalized.
 * @returns the complete SKILL.md text.
 */
export function renderSkillDocument(data: Record<string, unknown>, body: string): string {
  const yamlText = stringifyYaml(data, { lineWidth: 0 }).trimEnd()
  const normalized = body.replace(/\s+$/u, '')
  return `---\n${yamlText}\n---\n${normalized === '' ? '' : `\n${normalized}\n`}`
}

/**
 * Apply one editable change to a skill document, preserving every other frontmatter field.
 * @param text - the whole SKILL.md text.
 * @param change - the fields to change; omission keeps the current value.
 * @returns the rewritten document.
 * @throws {Error} when the document has no frontmatter block to edit.
 */
export function applyDocumentChange(text: string, change: SkillDocumentChange): string {
  const split = splitSkillDocument(text)
  if (split === undefined) throw new Error('skill document has no frontmatter block')
  const data: Record<string, unknown> = { ...split.data }
  if (change.description !== undefined) data.description = change.description
  if (change.whenToUse !== undefined) {
    if (change.whenToUse === '') delete data.whenToUse
    else data.whenToUse = change.whenToUse
  }
  if (change.invocation !== undefined) applyInvocation(data, change.invocation)
  return renderSkillDocument(data, change.content ?? split.body)
}

/** Write one invocation policy onto frontmatter data, replacing the previous keys. */
function applyInvocation(data: Record<string, unknown>, invocation: SkillInvocationPolicy): void {
  delete data['disable-model-invocation']
  delete data['user-invocable']
  if (!invocation.modelInvocable) data['disable-model-invocation'] = true
  if (!invocation.userInvocable) data['user-invocable'] = false
}

/** Parse the invocation policy exactly as the filesystem provider does. */
export function parseInvocationPolicy(data: Record<string, unknown>): SkillInvocationPolicy {
  rejectLegacyKey(data, 'disableModelInvocation')
  rejectLegacyKey(data, 'modelInvocable')
  rejectLegacyKey(data, 'userInvocable')
  return {
    modelInvocable: frontmatterBoolean(data, 'disable-model-invocation') !== true,
    userInvocable: frontmatterBoolean(data, 'user-invocable') !== false,
  }
}

function rejectLegacyKey(data: Record<string, unknown>, legacy: string): void {
  if (Object.hasOwn(data, legacy)) {
    throw new Error(`frontmatter field "${legacy}" is unsupported; use "disable-model-invocation" or "user-invocable"`)
  }
}

function frontmatterBoolean(data: Record<string, unknown>, key: string): boolean | undefined {
  if (!Object.hasOwn(data, key)) return undefined
  const value = data[key]
  if (typeof value === 'boolean') return value
  if (value === 1 || value === '1') return true
  if (value === 0 || value === '0') return false
  if (typeof value === 'string') {
    switch (value.toLowerCase()) {
      case 'true':
      case 'yes':
      case 'on':
        return true
      case 'false':
      case 'no':
      case 'off':
        return false
    }
  }
  throw new TypeError(`frontmatter field "${key}" must be a boolean`)
}

/** Read one non-empty string frontmatter field. */
export function stringField(data: Record<string, unknown>, key: string): string | undefined {
  const value = data[key]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function optionalString(data: Record<string, unknown>, key: string): { whenToUse?: string } {
  const value = data[key]
  return typeof value === 'string' && value.length > 0 ? { whenToUse: value } : {}
}
