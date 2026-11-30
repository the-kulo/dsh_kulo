/**
 * Host reader and installer of configured skill market indexes.
 *
 * This package owns the Service Provider role of the skill-repository seam: it
 * reads the index URLs Settings configures, lists their skills, downloads one
 * skill's files into the user skill root, and keeps a manifest that limits
 * removal and invocation edits to skills it installed. The filesystem skill
 * provider discovers the installed directories; this service never registers a
 * second catalog.
 *
 * @module @deepseek-ai/dsh-skill-market
 */

import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Context, Volatile } from '@deepseek-ai/cordis'
// Type-only: the Loader's Fiber.entry and `loader/volatile-update` augmentations.
import type {} from '@deepseek-ai/cordis-plugin-loader'
import z from '@deepseek-ai/schemastery'
import { writeFileAtomic, withFileLock } from '@deepseek-ai/dsh-atomic-write'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import type { SkillSummary } from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-agent-preset-registry/types'
import type { SkillIndex, SkillIndexEntry } from '@deepseek-ai/dsh-skill-market-index'
import { SkillIndexError, parseSkillIndex } from '@deepseek-ai/dsh-skill-market-index'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { normalizeIndexUrl } from './index-url.ts'
import { readManifest, writeManifest, type ManagedRecord } from './manifest.ts'
import { parseInvocationPolicy, readFrontmatter, validateSkillDocument, withInvocation } from './frontmatter.ts'
import { MAX_LIMIT, selectSkills } from './search.ts'
import type {
  InvocationChange, ManagedSkill, SkillCatalogScope, SkillIndexSummary, SkillInstallation, SkillListingEntry,
  SkillMarketSkills, SkillQuery, SkillSearchResult,
} from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Configured skill market index sources, listings, and managed installations. */
    skillMarket: SkillMarket
  }
}

/** Index sources and fetch limits. */
export interface Config {
  /** Index URLs in display order; Settings writes this field without remounting the service. */
  indexes: Volatile<string[]>
  /** Deadline for one index fetch, including the body. */
  fetchTimeoutMs: number
  /** Largest accepted index body in bytes. */
  maxBytes: number
  /** Lifetime of a successfully read index document. */
  cacheTtlMs: number
  /** Largest accepted downloaded file in bytes. */
  installMaxFileBytes: number
  /** Largest total size of one installed skill in bytes. */
  installMaxTotalBytes: number
  /** Install root; defaults to `$DSH_HOME/skills`, the filesystem provider's user root. */
  installDir?: string
  /** Directory of the installation manifest and staging areas; defaults to `$DSH_HOME/skill-market`. */
  stateDir?: string
}

/** The exact diagnostic of a failure, including a non-Error rejection. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Causes followed below a rejection; a deeper or cyclic chain is cut there. */
const MAX_CAUSES = 4

/** A rejection with its cause chain: a Node `fetch` failure is a bare `fetch failed` whose reason is its cause. */
function causeChainOf(error: unknown, depth = 0): string {
  return error instanceof Error && error.cause !== undefined && depth < MAX_CAUSES
    ? `${error.message}: ${causeChainOf(error.cause, depth + 1)}`
    : messageOf(error)
}

/** One fetched index document. */
interface IndexDocument {
  readonly index: SkillIndex
  /** Unix milliseconds. */
  readonly fetchedAt: number
}

interface CachedIndex {
  readonly document: IndexDocument
  readonly expiresAt: number
}

/** Reads, caches, installs, and removes skills from configured market indexes. */
export default class SkillMarket extends TypertRemoteService {
  static inject = ['skills']

  static Config = z.object({
    indexes: z.array(z.string().pattern(/^https?:\/\/\S+$/u)).default([]).volatile(),
    fetchTimeoutMs: z.natural().min(1).max(MAX_TIMER_DELAY_MS).default(15000),
    maxBytes: z.natural().min(1).default(128 * 1024 * 1024),
    cacheTtlMs: z.natural().default(600000),
    installMaxFileBytes: z.natural().min(1).default(4 * 1024 * 1024),
    installMaxTotalBytes: z.natural().min(1).default(16 * 1024 * 1024),
    installDir: z.string(),
    stateDir: z.string(),
  })

  private readonly lifetime = new AbortController()
  private readonly cache = new Map<string, CachedIndex>()
  private readonly pending = new Map<string, Promise<IndexDocument>>()
  private readonly errors = new Map<string, string>()
  private readonly entryId: string | undefined
  private readonly installDir: string
  private readonly stateDir: string
  private readonly manifestPath: string

  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'skillMarket')
    this.entryId = ctx.fiber.entry?.options.id
    const home = resolveDshHome()
    this.installDir = config.installDir === undefined ? join(home, 'skills') : resolve(config.installDir)
    this.stateDir = config.stateDir === undefined ? join(home, 'skill-market') : resolve(config.stateDir)
    this.manifestPath = join(this.stateDir, 'installed.json')
    ctx.on('loader/volatile-update', () => {
      const configured = new Set(this.sources().flatMap(source => source.error === undefined ? [source.url] : []))
      for (const url of [...this.cache.keys(), ...this.errors.keys()]) {
        if (!configured.has(url)) {
          this.cache.delete(url)
          this.errors.delete(url)
        }
      }
      this.changed()
    })
    ctx.effect(() => async () => {
      this.lifetime.abort(new Error('Skill market disposed'))
      await Promise.allSettled([...this.pending.values()])
    })
  }

  /**
   * List the configured index sources without fetching them.
   * @returns every source in order, with the title of its last successful read and, when the last read failed, its error.
   */
  @Remote
  listIndexes(): SkillIndexSummary[] {
    return this.sources().map(({ url, error: invalid }) => {
      const index = this.cache.get(url)?.document.index
      const error = invalid ?? this.errors.get(url)
      return {
        url,
        ...index === undefined ? {} : { title: index.title, ...index.description === undefined ? {} : { description: index.description } },
        ...error === undefined ? {} : { error },
      }
    })
  }

  /**
   * Replace the configured index sources through Settings, without remounting this service.
   * `skill-market/changed` announces the committed list.
   * @param urls - index URLs in display order.
   * @throws {RemoteError} `skill-market/invalid-index-url` for an invalid new URL or a repeated URL;
   * `skill-market/settings-unavailable` without Settings or a profile entry.
   */
  @Remote
  async setIndexes(urls: string[]): Promise<void> {
    const configured = new Set(this.config.indexes.get())
    const normalized = urls.map(url => configured.has(url) ? url : normalizeIndexUrl(url))
    const keys = normalized.map(url => URL.canParse(url) ? new URL(url).href : url)
    const repeated = normalized.find((_url, position) => keys.indexOf(keys[position] as string) !== position)
    if (repeated !== undefined) {
      throw new RemoteError('skill-market/invalid-index-url', `Index source listed twice: ${repeated}`, { url: repeated, reason: 'duplicate' })
    }
    const settings = this.ctx.get('settings')
    if (settings === undefined || this.entryId === undefined) {
      throw new RemoteError('skill-market/settings-unavailable', 'Index sources require the settings service and a profile entry', {})
    }
    await settings.update(this.entryId, { indexes: normalized })
  }

  /**
   * Return one page of the skills of a configured index that match a query. Concurrent reads of a URL share one
   * fetch; a successful document is reused for `cacheTtlMs` unless `refresh` is set.
   * @param url - a configured index URL.
   * @param query - text, label filter, order, page, and whether to bypass the cached document.
   * @returns the index header, the page's skills with installation status, the number of matches, and the next offset.
   * @throws {RemoteError} `skill-market/invalid-query`, `skill-market/unknown-index`, `skill-market/invalid-index-url`,
   *   `skill-market/fetch-failed`, or `skill-market/invalid-index`.
   */
  @Remote
  async search(url: string, query: SkillQuery): Promise<SkillSearchResult> {
    if (!Number.isSafeInteger(query.offset) || query.offset < 0) {
      throw new RemoteError('skill-market/invalid-query', 'offset must be a non-negative integer', { field: 'offset', reason: 'range' })
    }
    if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > MAX_LIMIT) {
      throw new RemoteError('skill-market/invalid-query', `limit must be an integer from 1 to ${String(MAX_LIMIT)}`, { field: 'limit', reason: 'range' })
    }
    const document = await this.document(url, query.refresh === true, query.fetchedAt)
    const matching = selectSkills(document.index, query)
    const page = matching.slice(query.offset, query.offset + query.limit)
    const installed = new Map((await readManifest(this.manifestPath)).map(record => [record.name, record]))
    const next = query.offset + page.length
    const { index } = document
    return {
      url,
      title: index.title,
      ...index.description === undefined ? {} : { description: index.description },
      metadata: index.metadata,
      fetchedAt: document.fetchedAt,
      entries: page.map(skill => listingOf(skill, installed.get(skill.name))),
      total: matching.length,
      nextOffset: next < matching.length ? next : null,
    }
  }

  /**
   * Download one listed skill into the install root and record it as managed.
   * @param url - a configured index URL.
   * @param name - the skill's kebab-case name.
   * @returns the new installation.
   * @throws {RemoteError} `skill-market/unknown-index`, `skill-market/unknown-skill`, `skill-market/already-installed`,
   *   or `skill-market/install-failed`.
   */
  @Remote('installSkill')
  async installSkill(url: string, name: string): Promise<ManagedSkill> {
    const entry = (await this.document(url, false)).index.skills.find(skill => skill.name === name)
    if (entry === undefined) throw new RemoteError('skill-market/unknown-skill', `${url} lists no ${name}`, { url, name })
    const target = join(this.installDir, name)
    if (await exists(target)) {
      throw new RemoteError('skill-market/already-installed', `A skill named ${name} is already installed`, { name })
    }
    await mkdir(this.stateDir, { recursive: true, mode: 0o700 })
    await mkdir(this.installDir, { recursive: true, mode: 0o700 })
    const staging = await mkdtemp(join(this.stateDir, 'staging-'))
    try {
      await this.download(entry, staging)
      let installed: ManagedRecord
      try {
        await rename(staging, target)
        installed = { name, indexUrl: url, installedAt: Date.now(), files: entry.files.map(file => file.path) }
        await this.commit(installed)
      } catch (error) {
        await rm(target, { recursive: true, force: true })
        throw error
      }
      this.changed()
      return managedOf(installed, await readInvocation(join(target, 'SKILL.md')))
    } catch (error) {
      await rm(staging, { recursive: true, force: true })
      if (error instanceof RemoteError) throw error
      throw new RemoteError('skill-market/install-failed', `Could not install ${name}: ${messageOf(error)}`, { name, reason: 'install' }, { cause: error })
    }
  }

  /**
   * Remove one managed installation from the install root.
   * @param name - the skill's kebab-case name.
   * @throws {RemoteError} `skill-market/not-managed` or `skill-market/install-failed`.
   */
  @Remote
  async uninstall(name: string): Promise<void> {
    await this.mutateManifest(async (records) => {
      if (!records.some(candidate => candidate.name === name)) {
        throw new RemoteError('skill-market/not-managed', `${name} was not installed from a skill index`, { name })
      }
      try {
        await rm(join(this.installDir, name), { recursive: true, force: true })
      } catch (error) {
        throw new RemoteError('skill-market/install-failed', `Could not remove ${name}: ${messageOf(error)}`, { name, reason: 'remove' }, { cause: error })
      }
      this.changed()
      return records.filter(candidate => candidate.name !== name)
    })
  }

  /**
   * Change one managed skill's model or user invocation policy by rewriting its frontmatter.
   * @param name - the skill's kebab-case name.
   * @param change - the flags to change; omission keeps the current value.
   * @throws {RemoteError} `skill-market/not-managed` or `skill-market/invocation-failed`.
   */
  @Remote
  async setInvocation(name: string, change: InvocationChange): Promise<void> {
    const path = join(this.installDir, name, 'SKILL.md')
    await this.mutateManifest(async (records) => {
      if (!records.some(candidate => candidate.name === name)) {
        throw new RemoteError('skill-market/not-managed', `${name} was not installed from a skill index`, { name })
      }
      let next: string
      try {
        const text = await readFile(path, 'utf8')
        next = withInvocation(text, change)
      } catch (error) {
        throw new RemoteError('skill-market/invocation-failed', `Could not edit ${name}: ${messageOf(error)}`, { name, reason: 'frontmatter' }, { cause: error })
      }
      try {
        await writeFileAtomic(path, next, { mode: 0o600 })
      } catch (error) {
        throw new RemoteError('skill-market/invocation-failed', `Could not write ${name}: ${messageOf(error)}`, { name, reason: 'write' }, { cause: error })
      }
      this.changed()
      return records
    })
  }

  /**
   * Read the managed installations and the catalog the registry currently exposes.
   * The catalog is read through the default preset's scope, because presets own
   * the filesystem skill provider in the web composition.
   * @returns managed skills with their current invocation, every visible skill marked when it is
   *   managed, and the scope that produced the visible catalog.
   */
  @Remote
  async skills(): Promise<SkillMarketSkills> {
    const records = await readManifest(this.manifestPath)
    const managed: ManagedSkill[] = []
    for (const record of records) {
      managed.push(managedOf(record, await readInvocation(join(this.installDir, record.name, 'SKILL.md'))))
    }
    const managedNames = new Set(records.map(record => record.name))
    const catalog = await this.visibleSkills()
    return {
      managed,
      visible: catalog.skills.map(skill => ({ ...skill, managed: managedNames.has(skill.name) })),
      scope: catalog.scope,
    }
  }

  /** List the skills the default preset's scope exposes for the default working directory. */
  private async visibleSkills(): Promise<{ skills: SkillSummary[], scope: SkillCatalogScope }> {
    const presets = this.ctx.get('agentPresets')
    const preset = presets?.defaultId
    const cwd = this.ctx.get('workingDirectory')?.defaultDirectory
    const lease = presets === undefined ? undefined : await presets.acquireScope(preset)
    try {
      return {
        skills: await this.ctx.skills.list({ cwd, scope: lease?.key }),
        scope: { ...preset === undefined ? {} : { preset }, ...cwd === undefined ? {} : { cwd } },
      }
    } finally {
      await lease?.[Symbol.asyncDispose]()
    }
  }

  /** Download one skill's files into a staging directory and validate its SKILL.md. */
  private async download(entry: SkillIndexEntry, staging: string): Promise<void> {
    let total = 0
    for (const file of entry.files) {
      const bytes = await this.fetchFile(file.url, entry.name)
      total += bytes.byteLength
      if (total > this.config.installMaxTotalBytes) {
        throw new RemoteError(
          'skill-market/install-failed',
          `${entry.name} exceeds ${String(this.config.installMaxTotalBytes)} bytes`,
          { name: entry.name, reason: 'too-large' },
        )
      }
      const segments = file.path.split('/')
      await mkdir(join(staging, ...segments.slice(0, -1)), { recursive: true })
      await writeFile(join(staging, ...segments), bytes)
    }
    const text = await readFile(join(staging, 'SKILL.md'), 'utf8')
    const validated = validateSkillDocument(text, entry.name)
    if (!validated.ok) {
      throw new RemoteError(
        'skill-market/install-failed',
        `${entry.name} has an unusable SKILL.md: ${validated.reason}`,
        { name: entry.name, reason: validated.reason },
      )
    }
  }

  private async fetchFile(url: string, name: string): Promise<Uint8Array> {
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(this.config.fetchTimeoutMs)])
    const failed = (reason: string, cause?: unknown): RemoteError =>
      new RemoteError('skill-market/install-failed', `Could not download ${url}: ${reason}`, { name, reason: 'download' }, { cause })
    let response: Response
    try {
      response = await fetch(url, { signal, redirect: 'follow' })
    } catch (error) {
      throw failed(causeChainOf(error), error)
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw failed(`HTTP ${String(response.status)}`)
    }
    const limit = this.config.installMaxFileBytes
    if (Number(response.headers.get('content-length') ?? 0) > limit) {
      await response.body?.cancel()
      throw failed(`file exceeds ${String(limit)} bytes`)
    }
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for await (const chunk of response.body ?? []) {
        size += chunk.byteLength
        if (size > limit) throw failed(`file exceeds ${String(limit)} bytes`)
        chunks.push(chunk)
      }
    } catch (error) {
      if (error instanceof RemoteError) throw error
      throw failed(messageOf(error), error)
    }
    const body = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      body.set(chunk, offset)
      offset += chunk.byteLength
    }
    return body
  }

  /** Add one record to the manifest under the writer lock. */
  private async commit(record: ManagedRecord): Promise<void> {
    await withFileLock(this.manifestPath, async () => {
      const records = await readManifest(this.manifestPath)
      if (records.some(candidate => candidate.name === record.name)) {
        throw new RemoteError('skill-market/already-installed', `A skill named ${record.name} is already installed`, { name: record.name })
      }
      await writeManifest(this.manifestPath, [...records, record])
    }, { waitMs: this.config.fetchTimeoutMs, signal: this.lifetime.signal })
  }

  /** Run one manifest mutation under the writer lock. */
  private async mutateManifest(
    change: (records: readonly ManagedRecord[]) => Promise<readonly ManagedRecord[]>,
  ): Promise<void> {
    await mkdir(this.stateDir, { recursive: true, mode: 0o700 })
    await withFileLock(this.manifestPath, async () => {
      const records = await readManifest(this.manifestPath)
      const next = await change(records)
      await writeManifest(this.manifestPath, next)
    }, { waitMs: this.config.fetchTimeoutMs, signal: this.lifetime.signal })
  }

  private changed(): void {
    this.ctx.emit('skill-market/changed')
  }

  /** The configured sources as written, each with the refusal that makes it unusable. */
  private sources(): { readonly url: string; readonly error?: string }[] {
    const seen = new Set<string>()
    return this.config.indexes.get().flatMap((url) => {
      if (seen.has(url)) return []
      seen.add(url)
      try {
        return normalizeIndexUrl(url) === url ? [{ url }] : [{ url, error: `Index URL is not in canonical form; use ${normalizeIndexUrl(url)}` }]
      } catch (error) {
        return [{ url, error: messageOf(error) }]
      }
    })
  }

  private configured(url: string): boolean {
    return this.sources().some(source => source.url === url && source.error === undefined)
  }

  private async document(url: string, refresh: boolean, fetchedAt?: number): Promise<IndexDocument> {
    const source = this.sources().find(candidate => candidate.url === url)
    if (source === undefined) throw new RemoteError('skill-market/unknown-index', `Not a configured index source: ${url}`, { url })
    if (source.error !== undefined) {
      throw new RemoteError('skill-market/invalid-index-url', source.error, { url, reason: 'configured' })
    }
    const cached = this.cache.get(url)
    const usable = cached !== undefined && (cached.expiresAt > Date.now() || cached.document.fetchedAt === fetchedAt)
    return !refresh && usable ? cached.document : await this.fetchShared(url)
  }

  private fetchShared(url: string): Promise<IndexDocument> {
    let pending = this.pending.get(url)
    if (pending === undefined) {
      pending = this.fetchIndex(url).then((index) => {
        // Distinct per URL even when two fetches finish within one millisecond.
        const fetchedAt = Math.max(Date.now(), (this.cache.get(url)?.document.fetchedAt ?? 0) + 1)
        const document = { index, fetchedAt }
        if (this.configured(url)) {
          this.cache.set(url, { document, expiresAt: Date.now() + this.config.cacheTtlMs })
          this.errors.delete(url)
        }
        return document
      }, (error: unknown) => {
        if (this.configured(url)) this.errors.set(url, messageOf(error))
        throw error
      }).finally(() => { this.pending.delete(url) })
      this.pending.set(url, pending)
    }
    return pending
  }

  private async fetchIndex(url: string): Promise<SkillIndex> {
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(this.config.fetchTimeoutMs)])
    const failed = (reason: string, cause?: unknown): RemoteError =>
      new RemoteError('skill-market/fetch-failed', `Could not fetch ${url}: ${reason}`, { url, reason }, { cause })
    let response: Response
    try {
      response = await fetch(url, { signal, redirect: 'error', headers: { accept: 'application/json' } })
    } catch (error) {
      throw failed(causeChainOf(error), error)
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw failed(`HTTP ${String(response.status)}`)
    }
    const bytes = await this.readBody(response, failed)
    let parsed: unknown
    try {
      parsed = JSON.parse(Buffer.from(bytes).toString('utf8'))
    } catch (error) {
      throw new RemoteError('skill-market/invalid-index', `${url}: the body is not JSON`, { url, path: '$', reason: 'json' }, { cause: error })
    }
    try {
      return parseSkillIndex(parsed, url)
    } catch (error) {
      if (!(error instanceof SkillIndexError)) throw error
      throw new RemoteError('skill-market/invalid-index', `${url}: ${error.message}`, { url, path: error.path, reason: error.reason }, { cause: error })
    }
  }

  /** Read the whole body, refusing it as soon as it exceeds `maxBytes`. */
  private async readBody(response: Response, failed: (reason: string, cause?: unknown) => RemoteError): Promise<Uint8Array> {
    const limit = this.config.maxBytes
    const tooLarge = `body exceeds ${String(limit)} bytes`
    if (Number(response.headers.get('content-length') ?? 0) > limit) {
      await response.body?.cancel()
      throw failed(tooLarge)
    }
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for await (const chunk of response.body ?? []) {
        size += chunk.byteLength
        if (size > limit) throw failed(tooLarge)
        chunks.push(chunk)
      }
    } catch (error) {
      if (error instanceof RemoteError) throw error
      throw failed(messageOf(error), error)
    }
    const body = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      body.set(chunk, offset)
      offset += chunk.byteLength
    }
    return body
  }
}

function listingOf(skill: SkillIndexEntry, record: ManagedRecord | undefined): SkillListingEntry {
  const installation: SkillInstallation = record === undefined
    ? { status: 'not-installed' }
    : { status: 'installed', installedAt: record.installedAt }
  return { ...skill, installation }
}

function managedOf(record: ManagedRecord, invocation: ManagedSkill['invocation']): ManagedSkill {
  return { name: record.name, indexUrl: record.indexUrl, installedAt: record.installedAt, files: record.files, invocation }
}

/** Read one installed skill's current invocation; an unreadable file reports the defaults. */
async function readInvocation(path: string): Promise<ManagedSkill['invocation']> {
  try {
    const frontmatter = readFrontmatter(await readFile(path, 'utf8'))
    return frontmatter === undefined ? { modelInvocable: true, userInvocable: true } : parseInvocationPolicy(frontmatter.data)
  } catch {
    // A skill the provider can still load keeps its default policy; an unreadable one is handled by the provider.
    return { modelInvocable: true, userInvocable: true }
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}
