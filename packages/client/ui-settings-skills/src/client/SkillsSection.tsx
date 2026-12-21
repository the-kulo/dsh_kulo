/**
 * Settings skills page: repositories, discover-and-install, managed installations,
 * the registry's visible catalog, and creating, editing, or removing skill documents.
 * @module @deepseek-ai/dsh-client-ui-settings-skills/client/SkillsSection
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type {
  InvocationChange, ManagedSkill, SkillCreateInput, SkillDocument, SkillDocumentChange, SkillIndexSummary,
  SkillListingEntry, SkillMarketSkills, SkillQuery, SkillSearchResult, VisibleSkill,
} from '@deepseek-ai/dsh-skill-market/types'
import {
  Button, IconEditOutlineRegular, IconGlobeOutlineRegular, IconPlusOutlineRegular, IconRefreshOutlineRegular,
  IconSearchOutlineRegular, IconSkillOutlineRegular, IconTrashOutlineRegular, Input, Modal, Switch, Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SkillsLocaleKey } from './locales.ts'
import {
  blankSkillValues, SkillEditorDialog, skillCreateInput, skillDocumentChange, skillValuesOf, type SkillEditorValues,
} from './SkillEditorDialog.tsx'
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
  /** Remove one writable skill, managed or not. */
  readonly deleteSkill: (name: string) => Promise<void>
  /** Create one skill in the user skill root. */
  readonly createSkill: (input: SkillCreateInput) => Promise<SkillDocument>
  /** Read one skill's editable document. */
  readonly readSkill: (name: string) => Promise<SkillDocument>
  /** Rewrite one skill's editable fields. */
  readonly updateSkill: (name: string, change: SkillDocumentChange) => Promise<void>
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

/** The skill editor dialog's open state: closed, creating, or rewriting one skill. */
type EditorState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'create'; readonly values: SkillEditorValues }
  | { readonly kind: 'edit'; readonly values: SkillEditorValues }

/** Render the skills Settings section. */
export function SkillsSection({
  t, indexes, setIndexes, search, install, setInvocation, skills, subscribe, resolveText,
  deleteSkill, createSkill, readSkill, updateSkill,
}: SkillsSectionProps): React.ReactElement {
  const [revision, setRevision] = useState(0)
  const [catalog, setCatalog] = useState<SkillMarketSkills | null>(null)
  const [sources, setSources] = useState<readonly SkillIndexSummary[]>([])
  const [rows, setRows] = useState<readonly DiscoverRow[]>([])
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [visibleQuery, setVisibleQuery] = useState('')
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set<string>())
  const [failure, setFailure] = useState<string | null>(null)
  const [editor, setEditor] = useState<EditorState>({ kind: 'closed' })
  const [editorFailure, setEditorFailure] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<VisibleSkill | null>(null)
  const [deleteFailure, setDeleteFailure] = useState<string | null>(null)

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

  /** Run one mutating read that must report its own failure and keep its result. */
  const loadBusy = useCallback(<T,>(key: string, action: () => Promise<T>): Promise<T> => {
    setBusy(previous => new Set(previous).add(key))
    return action().then((value) => {
      setRevision(previous => previous + 1)
      return value
    }).finally(() => {
      setBusy(previous => {
        const next = new Set(previous)
        next.delete(key)
        return next
      })
    })
  }, [])

  const managed = useMemo(() => catalog?.managed ?? [], [catalog])
  const visible = useMemo(() => catalog?.visible ?? [], [catalog])
  const shown = useMemo(() => {
    const text = visibleQuery.trim().toLowerCase()
    if (text === '') return visible
    return visible.filter(skill =>
      skill.name.toLowerCase().includes(text) || skill.description.toLowerCase().includes(text))
  }, [visible, visibleQuery])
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
      await deleteSkill(skill.name)
    })
  }

  function changeInvocation(skill: ManagedSkill, change: InvocationChange): void {
    void markBusy(`invocation:${skill.name}`, async () => {
      await setInvocation(skill.name, change)
    })
  }

  function openCreate(): void {
    setEditorFailure(null)
    setEditor({ kind: 'create', values: blankSkillValues() })
  }

  async function openEdit(skill: VisibleSkill): Promise<void> {
    try {
      const document = await loadBusy(`read:${skill.name}`, () => readSkill(skill.name))
      setEditorFailure(null)
      setEditor({ kind: 'edit', values: skillValuesOf(document) })
    } catch (error) {
      setFailure(messageOf(error))
    }
  }

  async function submitEditor(values: SkillEditorValues): Promise<void> {
    if (editor.kind === 'closed') return
    const key = editor.kind === 'edit' ? `update:${values.name}` : 'create'
    try {
      if (editor.kind === 'edit') {
        await loadBusy(key, async () => { await updateSkill(values.name, skillDocumentChange(values)) })
      } else {
        await loadBusy(key, () => createSkill(skillCreateInput(values)))
      }
      setEditor({ kind: 'closed' })
      setEditorFailure(null)
    } catch (error) {
      setEditorFailure(messageOf(error))
    }
  }

  function askDelete(skill: VisibleSkill): void {
    setDeleteFailure(null)
    setDeleting(skill)
  }

  async function confirmDelete(): Promise<void> {
    if (deleting === null) return
    try {
      await loadBusy(`delete:${deleting.name}`, async () => { await deleteSkill(deleting.name) })
      setDeleting(null)
      setDeleteFailure(null)
    } catch (error) {
      setDeleteFailure(messageOf(error))
    }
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
        <div className={css.cardHeader}>
          <h3 className={css.cardTitle}>{t('visibleTitle')}</h3>
          <Button
            size="sm"
            variant="outline"
            icon={<IconPlusOutlineRegular size={16} />}
            disabled={busy.has('create')}
            onClick={openCreate}
          >
            {t('createSkill')}
          </Button>
        </div>
        <p className={css.count}>
          {t('skillCount', { count: shown.length })}
          {' · '}
          {catalog?.scope?.preset === undefined
            ? t('scopeDirectory', { cwd: catalog?.scope?.cwd ?? '' })
            : t('scopeLine', { preset: catalog.scope.preset, cwd: catalog.scope.cwd ?? '' })}
        </p>
        <Input
          icon={<IconSearchOutlineRegular size={16} />}
          className={css.filterInput as string}
          value={visibleQuery}
          aria-label={t('filterVisible')}
          placeholder={t('filterVisible')}
          onChange={(event) => { setVisibleQuery(event.target.value) }}
        />
        {shown.length === 0
          ? <p className={css.empty}>{visible.length === 0 ? t('visibleEmpty') : t('emptyVisibleFilter')}</p>
          : shown.map((skill) => (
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
              {skill.writable ? (
                <div className={css.rowActions}>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<IconEditOutlineRegular size={16} />}
                    disabled={busy.has(`read:${skill.name}`) || busy.has(`update:${skill.name}`)}
                    onClick={() => { void openEdit(skill) }}
                  >
                    {t('editSkill')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<IconTrashOutlineRegular size={16} />}
                    disabled={busy.has(`delete:${skill.name}`)}
                    onClick={() => { askDelete(skill) }}
                  >
                    {t('deleteSkill')}
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
      </section>

      {editor.kind === 'closed' ? null : (
        <SkillEditorDialog
          key={editor.kind === 'edit' ? editor.values.name : 'new'}
          editing={editor.kind === 'edit'}
          values={editor.values}
          busy={busy.has(editor.kind === 'edit' ? `update:${editor.values.name}` : 'create')}
          failure={editorFailure}
          t={t}
          onClose={() => { setEditor({ kind: 'closed' }); setEditorFailure(null) }}
          onSubmit={(values) => { void submitEditor(values) }}
        />
      )}

      {deleting === null ? null : (
        <Modal
          open
          onClose={() => { setDeleting(null); setDeleteFailure(null) }}
          title={t('deleteTitle', { name: deleting.name })}
          closeLabel={t('close')}
          className={css.dialog as string}
          footer={(
            <>
              <Button variant="outline" disabled={busy.has(`delete:${deleting.name}`)} onClick={() => { setDeleting(null); setDeleteFailure(null) }}>
                {t('cancel')}
              </Button>
              <Button variant="primary" disabled={busy.has(`delete:${deleting.name}`)} onClick={() => { void confirmDelete() }}>
                {t('deleteConfirm')}
              </Button>
            </>
          )}
        >
          <p className={css.dialogText}>{t('deleteDescription', { name: deleting.name })}</p>
          {deleteFailure === null ? null : <p className={css.dialogError} role="alert">{deleteFailure}</p>}
        </Modal>
      )}
    </section>
  )
}
