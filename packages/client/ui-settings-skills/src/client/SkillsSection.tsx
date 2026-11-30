/**
 * Settings skills page: repositories, discover-and-install, managed installations,
 * and the registry's visible catalog.
 * @module @deepseek-ai/dsh-client-ui-settings-skills/client/SkillsSection
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type {
  InvocationChange, ManagedSkill, SkillIndexSummary, SkillListingEntry, SkillMarketSkills, SkillQuery,
  SkillSearchResult,
} from '@deepseek-ai/dsh-skill-market/types'
import {
  Button, IconGlobeOutlineRegular, IconRefreshOutlineRegular, IconSearchOutlineRegular, IconSkillOutlineRegular,
  IconTrashOutlineRegular, Input, Switch, Tag,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SkillsLocaleKey } from './locales.ts'
import css from './SkillsSection.module.css'

/** Remote face injected by the Client plugin. */
export interface SkillsSectionInjected {
  /** Read the configured index sources without fetching them. */
  readonly indexes: () => Promise<SkillIndexSummary[]>
  /** Replace the configured index sources. */
  readonly setIndexes: (urls: readonly string[]) => Promise<void>
  /** Read one page of a configured index that matches a query. */
  readonly search: (url: string, query: SkillQuery) => Promise<SkillSearchResult>
  /** Install one listed skill into the user skill root. */
  readonly install: (url: string, name: string) => Promise<void>
  /** Remove one managed installation. */
  readonly uninstall: (name: string) => Promise<void>
  /** Change one managed skill's invocation policy. */
  readonly setInvocation: (name: string, change: InvocationChange) => Promise<void>
  /** Read the managed installations and the visible catalog. */
  readonly skills: () => Promise<SkillMarketSkills>
  /** Subscribe to Host-side changes; returns the disposer. */
  readonly subscribe: (listener: () => void) => () => void
  /** Resolve market text in the current language. */
  readonly resolveText: (text: LocalizedText) => string
}

/** Props supplied by the Settings slot renderer. */
export type SkillsSectionProps = PropsRuntime<'settings.section'>
  & PropsLocale<'settings.skills'>
  & InjectFace<SkillsSectionInjected>

/** One discover row: the index it came from and its entry. */
interface DiscoverRow {
  readonly url: string
  /** Index title, or its URL when the index declares none. */
  readonly source: string
  readonly entry: SkillListingEntry
}

/** The first page size requested per repository. */
const PAGE_SIZE = 100

/** Debounce between a keystroke and the repository reads. */
const SEARCH_DELAY_MS = 250

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Map a discovery source to its localized label key. */
function sourceKey(source: string): SkillsLocaleKey {
  switch (source) {
    case 'project-dsh': return 'sourceProjectDsh'
    case 'project-agents': return 'sourceProjectAgents'
    case 'user-dsh': return 'sourceUserDsh'
    case 'user-agents': return 'sourceUserAgents'
    case 'bundled': return 'sourceBundled'
    case 'custom': return 'sourceCustom'
    case 'runtime': return 'sourceRuntime'
    default: return 'sourceOther'
  }
}

/** Render the skills Settings section. */
export function SkillsSection({
  t, indexes, setIndexes, search, install, uninstall, setInvocation, skills, subscribe, resolveText,
}: SkillsSectionProps): React.ReactElement {
  const [revision, setRevision] = useState(0)
  const [catalog, setCatalog] = useState<SkillMarketSkills | null>(null)
  const [sources, setSources] = useState<readonly SkillIndexSummary[]>([])
  const [rows, setRows] = useState<readonly DiscoverRow[]>([])
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set<string>())
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => subscribe(() => { setRevision(value => value + 1) }), [subscribe])

  useEffect(() => {
    let current = true
    void indexes().then(
      (value) => { if (current) setSources(value) },
      (error: unknown) => { if (current) setFailure(messageOf(error)) },
    )
    void skills().then(
      (value) => { if (current) setCatalog(value) },
      (error: unknown) => { if (current) setFailure(messageOf(error)) },
    )
    return () => { current = false }
  }, [indexes, skills, revision])

  useEffect(() => {
    if (sources.length === 0) {
      setRows([])
      return undefined
    }
    let current = true
    const timer = setTimeout(() => {
      const text = query.trim()
      void Promise.all(sources.map(async (source) => {
        try {
          const page = await search(source.url, {
            ...text === '' ? {} : { text },
            sort: { kind: 'relevance' },
            offset: 0,
            limit: PAGE_SIZE,
          })
          return page.entries.map((entry): DiscoverRow => ({
            url: source.url,
            source: source.title === undefined ? source.url : resolveText(source.title),
            entry,
          }))
        } catch {
          // A repository that cannot be read keeps its own row error; it does not block the others.
          return []
        }
      })).then((pages) => {
        if (!current) return
        const merged = pages.flat()
        const seen = new Set<string>()
        setRows(merged.filter((row) => {
          const key = `${row.url}/${row.entry.name}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        }))
      })
    }, SEARCH_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [sources, query, search, resolveText, revision])

  const markBusy = useCallback((key: string, action: () => Promise<void>): Promise<void> => {
    setBusy(previous => new Set(previous).add(key))
    return action().then(
      () => setRevision(value => value + 1),
      (error: unknown) => setFailure(messageOf(error)),
    ).finally(() => {
      setBusy(previous => {
        const next = new Set(previous)
        next.delete(key)
        return next
      })
    })
  }, [])

  const managed = useMemo(() => catalog?.managed ?? [], [catalog])
  const visible = useMemo(() => catalog?.visible ?? [], [catalog])
  const installedNames = useMemo(
    () => new Set(managed.map((skill) => skill.name)),
    [managed],
  )

  function addRepository(): void {
    const url = draft.trim()
    if (url === '') return
    setDraft('')
    void markBusy('repositories', async () => {
      await setIndexes([...sources.map(source => source.url), url])
    })
  }

  function removeRepository(url: string): void {
    void markBusy('repositories', async () => {
      await setIndexes(sources.map(source => source.url).filter(item => item !== url))
    })
  }

  function installOne(row: DiscoverRow): void {
    void markBusy(`install:${row.entry.name}`, async () => {
      await install(row.url, row.entry.name)
    })
  }

  function uninstallOne(skill: ManagedSkill): void {
    void markBusy(`uninstall:${skill.name}`, async () => {
      await uninstall(skill.name)
    })
  }

  function changeInvocation(skill: ManagedSkill, change: InvocationChange): void {
    void markBusy(`invocation:${skill.name}`, async () => {
      await setInvocation(skill.name, change)
    })
  }

  return (
    <section className={css.section}>
      <header className={css.header}>
        <div className={css.headerBody}>
          <h2 className={css.title}>{t('title')}</h2>
          <p className={css.description}>{t('description')}</p>
        </div>
        <Button
          size="sm"
          variant="outline"
          icon={<IconRefreshOutlineRegular size={16} />}
          onClick={() => { setRevision(value => value + 1) }}
        >
          {t('refresh')}
        </Button>
      </header>

      {failure === null
        ? null
        : (
          <div className={css.banner} role="alert">
            <span className={css.bannerText}>{failure}</span>
            <Button size="sm" variant="outline" onClick={() => { setFailure(null); setRevision(value => value + 1) }}>
              {t('retry')}
            </Button>
          </div>
        )}

      <section className={css.card}>
        <h3 className={css.cardTitle}>{t('reposTitle')}</h3>
        <div className={css.addRow}>
          <Input
            className={css.addInput as string}
            value={draft}
            placeholder={t('addPlaceholder')}
            onChange={(event) => { setDraft(event.target.value) }}
          />
          <Button size="sm" variant="outline" disabled={busy.has('repositories')} onClick={addRepository}>
            {t('add')}
          </Button>
        </div>
        {sources.length === 0
          ? <p className={css.empty}>{t('emptyIndexes')}</p>
          : sources.map((source) => (
            <div className={css.row} key={source.url}>
              <span className={css.rowIcon}><IconGlobeOutlineRegular size={16} /></span>
              <div className={css.rowBody}>
                <span className={css.rowTitle}>{source.title === undefined ? source.url : resolveText(source.title)}</span>
                {source.error === undefined ? null : <span className={css.rowError}>{source.error}</span>}
              </div>
              <Button size="sm" variant="outline" disabled={busy.has('repositories')} onClick={() => { removeRepository(source.url) }}>
                {t('remove')}
              </Button>
            </div>
          ))}
      </section>

      <section className={css.card}>
        <h3 className={css.cardTitle}>{t('discoverTitle')}</h3>
        <Input
          icon={<IconSearchOutlineRegular size={16} />}
          value={query}
          placeholder={t('searchPlaceholder')}
          onChange={(event) => { setQuery(event.target.value) }}
        />
        {rows.length === 0
          ? <p className={css.empty}>{sources.length === 0 ? t('emptyIndexes') : t('emptyDiscover')}</p>
          : rows.map((row) => {
            const installed = row.entry.installation.status === 'installed' || installedNames.has(row.entry.name)
            const working = busy.has(`install:${row.entry.name}`)
            return (
              <div className={css.row} key={`${row.url}/${row.entry.name}`}>
                <span className={css.rowIcon}><IconSkillOutlineRegular size={16} /></span>
                <div className={css.rowBody}>
                  <span className={css.rowTitle}>
                    {row.entry.name}
                    {row.entry.labels.length === 0
                      ? null
                      : <span className={css.tags}>{row.entry.labels.map((label) => <Tag key={label} tone="quiet">{label}</Tag>)}</span>}
                  </span>
                  <span className={css.rowText}>{resolveText(row.entry.description)}</span>
                  <span className={css.rowMeta}>{row.source}</span>
                </div>
                <Button size="sm" disabled={installed || working} onClick={() => { installOne(row) }}>
                  {installed ? t('installed') : working ? t('installing') : t('install')}
                </Button>
              </div>
            )
          })}
      </section>

      <section className={css.card}>
        <h3 className={css.cardTitle}>{t('managedTitle')}</h3>
        {managed.length === 0
          ? <p className={css.empty}>{t('managedEmpty')}</p>
          : managed.map((skill) => {
            const working = busy.has(`uninstall:${skill.name}`) || busy.has(`invocation:${skill.name}`)
            return (
              <div className={css.row} key={skill.name}>
                <span className={css.rowIcon}><IconSkillOutlineRegular size={16} /></span>
                <div className={css.rowBody}>
                  <span className={css.rowTitle}>{skill.name}</span>
                  <span className={css.rowText}>{t('filesCount', { count: skill.files.length })}</span>
                  <div className={css.switches}>
                    <label className={css.switchLabel}>
                      <Switch
                        checked={skill.invocation.modelInvocable}
                        label={t('modelInvocable')}
                        disabled={working}
                        onChange={(next) => { changeInvocation(skill, { modelInvocable: next }) }}
                      />
                      <span>{t('modelInvocable')}</span>
                    </label>
                    <label className={css.switchLabel}>
                      <Switch
                        checked={skill.invocation.userInvocable}
                        label={t('userInvocable')}
                        disabled={working}
                        onChange={(next) => { changeInvocation(skill, { userInvocable: next }) }}
                      />
                      <span>{t('userInvocable')}</span>
                    </label>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  icon={<IconTrashOutlineRegular size={16} />}
                  disabled={working}
                  onClick={() => { uninstallOne(skill) }}
                >
                  {t('uninstall')}
                </Button>
              </div>
            )
          })}
      </section>

      <section className={css.card}>
        <h3 className={css.cardTitle}>{t('visibleTitle')}</h3>
        <p className={css.count}>
          {t('skillCount', { count: visible.length })}
          {' · '}
          {catalog?.scope?.preset === undefined
            ? t('scopeDirectory', { cwd: catalog?.scope?.cwd ?? '' })
            : t('scopeLine', { preset: catalog.scope.preset, cwd: catalog.scope.cwd ?? '' })}
        </p>
        {visible.length === 0
          ? <p className={css.empty}>{t('visibleEmpty')}</p>
          : visible.map((skill) => (
            <div className={css.row} key={skill.name}>
              <span className={css.rowIcon}><IconSkillOutlineRegular size={16} /></span>
              <div className={css.rowBody}>
                <span className={css.rowTitle}>
                  {skill.name}
                  {skill.managed ? <span className={css.tags}><Tag tone="info">{t('installed')}</Tag></span> : null}
                </span>
                <span className={css.rowText}>{skill.description}</span>
                <span className={css.rowMeta}>
                  {t('source')}
                  {' · '}
                  {t(sourceKey(skill.source))}
                  {' · '}
                  {skill.provider}
                </span>
              </div>
            </div>
          ))}
      </section>
    </section>
  )
}
