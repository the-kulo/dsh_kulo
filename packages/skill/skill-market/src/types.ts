/** JSON-safe records and events of the skill market Remote namespace. */
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type { SkillInvocationPolicy, SkillLayout, SkillSource, SkillSummary } from '@deepseek-ai/dsh-skill'
import type { SkillIndexEntry, SkillIndexMetadata } from '@deepseek-ai/dsh-skill-market-index'
import type {} from '@deepseek-ai/dsh-typert-protocol'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** An index URL is not http(s), or carries credentials or a fragment. */
    'skill-market/invalid-index-url': { readonly url: string; readonly reason: string }
    /** The URL is not one of the configured index sources. */
    'skill-market/unknown-index': { readonly url: string }
    /** The index could not be fetched: network failure, timeout, redirect, non-2xx status, or a body over the size limit. */
    'skill-market/fetch-failed': { readonly url: string; readonly reason: string }
    /** The fetched document is not valid format-1 JSON; `path` names the offending JSON value. */
    'skill-market/invalid-index': { readonly url: string; readonly path: string; readonly reason: string }
    /** A search page request is out of range; `field` names the offending query field. */
    'skill-market/invalid-query': { readonly field: string; readonly reason: string }
    /** Index sources cannot be saved without the settings service and this service's profile entry. */
    'skill-market/settings-unavailable': Record<string, never>
    /** The index lists no such skill. */
    'skill-market/unknown-skill': { readonly name: string; readonly url?: string }
    /** The skill is not file-backed in a writable root, so it cannot be edited or removed. */
    'skill-market/not-writable': { readonly name: string }
    /** A create or update input violates the skill document grammar; `field` names the offending field. */
    'skill-market/invalid-document': { readonly name: string; readonly field: string; readonly reason: string }
    /** A skill document could not be read or written; `reason` names the refused step. */
    'skill-market/document-failed': { readonly name: string; readonly reason: string }
    /** A skill cannot be installed; `reason` names the refused step. */
    'skill-market/install-failed': { readonly name: string; readonly reason: string }
    /** The skill directory already exists, so the install would overwrite an unmanaged skill. */
    'skill-market/already-installed': { readonly name: string }
    /** The skill is not one this service installed, so it cannot be removed or reconfigured. */
    'skill-market/not-managed': { readonly name: string }
    /** An invocation change was refused because the skill file has no editable frontmatter. */
    'skill-market/invocation-failed': { readonly name: string; readonly reason: string }
  }
}

/** One configured index source and what the last read learned about it. */
export interface SkillIndexSummary {
  readonly url: string
  /** Market title from the last successful read. */
  readonly title?: LocalizedText
  readonly description?: LocalizedText
  /** Failure message of the last read when it failed. */
  readonly error?: string
}

/** How a listed skill relates to this service's installations. */
export type SkillInstallation =
  | { readonly status: 'not-installed' }
  | { readonly status: 'installed'; readonly installedAt: number }

/** One index skill with its installation status. */
export interface SkillListingEntry extends SkillIndexEntry {
  readonly installation: SkillInstallation
}

/** Order of search results; ties keep index order. `relevance` ranks by text match, best first. */
export type SkillSort = { readonly kind: 'index' } | { readonly kind: 'relevance' }

/** One page request over one index; a label id the index does not declare matches no skill. */
export interface SkillQuery {
  /**
   * Text matched case-insensitively against the skill name, keywords, labels, and every language of the title,
   * description, and `whenToUse`. Every whitespace-separated word must appear somewhere; text without letters or
   * digits matches every skill.
   */
  readonly text?: string
  /** Declared label id the skill must have. */
  readonly label?: string
  readonly sort: SkillSort
  /** Number of matching skills to skip; a non-negative integer. */
  readonly offset: number
  /** Largest number of skills returned; an integer from 1 to 100. */
  readonly limit: number
  /** Fetch again instead of using a cached document. */
  readonly refresh?: boolean
  /**
   * `fetchedAt` of an earlier page: answer from that document while it is still cached, even after `cacheTtlMs`.
   * Without `refresh`, a replaced document is answered as without this field.
   */
  readonly fetchedAt?: number
}

/** One page of matching skills with the index facts a market view displays. */
export interface SkillSearchResult {
  readonly url: string
  readonly title: LocalizedText
  readonly description?: LocalizedText
  readonly metadata: SkillIndexMetadata
  /** Fetch time of the document answering this page, in Unix milliseconds; a different value means a different document. */
  readonly fetchedAt: number
  readonly entries: readonly SkillListingEntry[]
  readonly total: number
  /** `offset` of the next page, or null after the last. */
  readonly nextOffset: number | null
}

/** One skill this service installed, with the invocation its file currently declares. */
export interface ManagedSkill {
  readonly name: string
  /** Configured index URL the skill was installed from. */
  readonly indexUrl: string
  /** Install time in Unix milliseconds. */
  readonly installedAt: number
  /** Files the install wrote, relative to the skill directory. */
  readonly files: readonly string[]
  readonly invocation: SkillInvocationPolicy
}

/** One skill the registry currently exposes, marked when this service manages its directory. */
export interface VisibleSkill extends SkillSummary {
  readonly managed: boolean
  /** Whether Settings may rewrite or remove this skill's document. */
  readonly writable: boolean
}

/** One skill document Settings can read and, when `writable`, rewrite. */
export interface SkillDocument {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly invocation: SkillInvocationPolicy
  /** Markdown body without frontmatter. */
  readonly content: string
  readonly source: SkillSource
  readonly provider: string
  /** Storage shape; absent when the provider does not distinguish. */
  readonly layout?: SkillLayout
  /** Absolute instruction file path when the skill is file-backed. */
  readonly path?: string
  readonly writable: boolean
}

/** Fields a new skill is created with. */
export interface SkillCreateInput {
  readonly name: string
  readonly description: string
  /** Empty string omits the field. */
  readonly whenToUse?: string
  readonly invocation?: SkillInvocationPolicy
  readonly content: string
}

/** Editable fields of one skill document; omitted members keep their current value. */
export interface SkillDocumentChange {
  readonly description?: string
  /** Empty string clears the field. */
  readonly whenToUse?: string
  readonly invocation?: SkillInvocationPolicy
  readonly content?: string
}

/** The managed installations and the catalog view behind the settings page. */
export interface SkillMarketSkills {
  readonly managed: readonly ManagedSkill[]
  readonly visible: readonly VisibleSkill[]
  /** Which preset scope and working directory produced `visible`, for the page's caption. */
  readonly scope: SkillCatalogScope
}

/** The preset scope and working directory a catalog view was read through. */
export interface SkillCatalogScope {
  /** Default preset id; absent when no preset registry is mounted. */
  readonly preset?: string
  /** Working directory whose project roots were scanned; absent when unavailable. */
  readonly cwd?: string
}

/** The invocation change a caller requests; omitted members keep the file's current value. */
export type InvocationChange = Partial<SkillInvocationPolicy>

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * The configured index sources, an installation, or an invocation policy changed.
     * @mode emit
     */
    'skill-market/changed'(): void
  }
}
