/**
 * The Skills tab: discover rows from the configured repositories with the add-repository and new-skill actions beside
 * the first heading, the installed skills with their invocation switches, and the repositories themselves.
 * @module @deepseek-ai/dsh-client-ui-connectors/client/SkillsTab
 */

import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type {
  InvocationChange, SkillCreateInput, SkillDocument, SkillDocumentChange, SkillIndexSummary,
  SkillListingEntry, SkillMarketSkills, SkillQuery, SkillSearchResult, VisibleSkill,
} from '@deepseek-ai/dsh-skill-market/types'
import {
  Button, IconEditOutlineRegular, IconGlobeOutlineRegular, IconPlusOutlineRegular, IconRefreshOutlineRegular,
  IconSearchOutlineRegular, IconSkillOutlineRegular, IconTrashOutlineRegular, Input, Modal, Switch, Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SkillsLocaleKey } from './skills-locales.ts'
import {
  blankSkillValues, SkillEditorDialog, skillCreateInput, skillDocumentChange, skillValuesOf, type SkillEditorValues,
} from './SkillEditorDialog.tsx'
import css from './SkillsTab.module.css'

/** Remote face injected by the Client plugin. */
export interface SkillsTabInjected {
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

/** Props supplied by the Plugins page's tab renderer. */
export type SkillsTabProps = PropsRuntime<'plugins.tab'>
  & PropsLocale<'connectors.skills'>
  & InjectFace<SkillsTabInjected>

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

/**
 * List the discover rows of every configured repository, with the add-repository and new-skill actions at the end of
 * the first heading's row, above the installed skills and the repositories themselves. A repository install, removal,
 * or invocation change refreshes the catalog through the Host's change event.
 * @param props - the dictionary and the injected skill-market face.
 * @returns the tab's content.
 */
export function SkillsTab({
  t, indexes, setIndexes, search, install, setInvocation, skills, subscribe, resolveText,
  deleteSkill, createSkill, readSkill, updateSkill,
}: SkillsTabProps): ReactNode {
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
  const [repoDialog, setRepoDialog] = useState(false)
  const [repoFailure, setRepoFailure] = useState<string | null>(null)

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
      setBusy((previous) => {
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
      setBusy((previous) => {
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
    () => new Set(managed.map(skill => skill.name)),
    [managed],
  )

  const submitRepository = useCallback((): void => {
    const url = draft.trim()
    if (url === '') return
    setBusy(previous => new Set(previous).add('repositories'))
    void setIndexes([...sources.map(source => source.url), url]).then(() => {
      setRevision(value => value + 1)
      setRepoDialog(false)
      setDraft('')
      setRepoFailure(null)
    }, (error: unknown) => { setRepoFailure(messageOf(error)) }).finally(() => {
      setBusy((previous) => {
        const next = new Set(previous)
        next.delete('repositories')
        return next
      })
    })
  }, [draft, setIndexes, sources])

  const removeRepository = useCallback((url: string): void => {
    void markBusy('repositories', async () => {
      await setIndexes(sources.map(source => source.url).filter(item => item !== url))
    })
  }, [markBusy, setIndexes, sources])

  const installOne = useCallback((row: DiscoverRow): void => {
    void markBusy(`install:${row.entry.name}`, async () => {
      await install(row.url, row.entry.name)
    })
  }, [install, markBusy])

  const uninstallOne = useCallback((name: string): void => {
    void markBusy(`uninstall:${name}`, async () => {
      await deleteSkill(name)
    })
  }, [deleteSkill, markBusy])

  const changeInvocation = useCallback((name: string, change: InvocationChange): void => {
    void markBusy(`invocation:${name}`, async () => {
      await setInvocation(name, change)
    })
  }, [markBusy, setInvocation])

  const openCreate = useCallback((): void => {
    setEditorFailure(null)
    setEditor({ kind: 'create', values: blankSkillValues() })
  }, [])

  const openEdit = useCallback(async (skill: VisibleSkill): Promise<void> => {
    try {
      const document = await loadBusy(`read:${skill.name}`, () => readSkill(skill.name))
      setEditorFailure(null)
      setEditor({ kind: 'edit', values: skillValuesOf(document) })
    } catch (error) {
      setFailure(messageOf(error))
    }
  }, [loadBusy, readSkill])

  const submitEditor = useCallback(async (values: SkillEditorValues): Promise<void> => {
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
  }, [createSkill, editor, loadBusy, updateSkill])

  const askDelete = useCallback((skill: VisibleSkill): void => {
    setDeleteFailure(null)
    setDeleting(skill)
  }, [])

  const confirmDelete = useCallback(async (): Promise<void> => {
    if (deleting === null) return
    try {
      await loadBusy(`delete:${deleting.name}`, async () => { await deleteSkill(deleting.name) })
      setDeleting(null)
      setDeleteFailure(null)
    } catch (error) {
      setDeleteFailure(messageOf(error))
    }
  }, [deleteSkill, deleting, loadBusy])

  const openRepoDialog = useCallback((): void => {
    setRepoFailure(null)
    setRepoDialog(true)
  }, [])

  const refreshCatalog = useCallback((): void => {
    setRevision(value => value + 1)
  }, [])

  const retryLoad = useCallback((): void => {
    setFailure(null)
    setRevision(value => value + 1)
  }, [])

  const changeQuery = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setQuery(event.target.value)
  }, [])

  const changeVisibleQuery = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setVisibleQuery(event.target.value)
  }, [])

  const changeDraft = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setDraft(event.target.value)
  }, [])

  const closeEditor = useCallback((): void => {
    setEditor({ kind: 'closed' })
    setEditorFailure(null)
  }, [])

  const handleEditorSubmit = useCallback((values: SkillEditorValues): void => {
    void submitEditor(values)
  }, [submitEditor])

  const closeDeleteDialog = useCallback((): void => {
    setDeleting(null)
    setDeleteFailure(null)
  }, [])

  const confirmDeleteClick = useCallback((): void => {
    void confirmDelete()
  }, [confirmDelete])

  const closeRepoDialog = useCallback((): void => {
    setRepoDialog(false)
    setRepoFailure(null)
  }, [])

  return (
    <section className={css.section} data-skills-tab>
      <div className={css.headingRow}>
        <h3 className={css.heading}>{t('discoverTitle')}</h3>
        <div className={css.actions}>
          <Button
            size="sm"
            variant="outline"
            icon={<IconPlusOutlineRegular size={16} />}
            onClick={openRepoDialog}
          >
            {t('addRepository')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            icon={<IconPlusOutlineRegular size={16} />}
            disabled={busy.has('create')}
            onClick={openCreate}
          >
            {t('createSkill')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<IconRefreshOutlineRegular size={16} />}
            aria-label={t('refresh')}
            onClick={refreshCatalog}
          />
        </div>
      </div>
      <Input
        className={css.search as string}
        icon={<IconSearchOutlineRegular size={16} />}
        value={query}
        aria-label={t('searchPlaceholder')}
        placeholder={t('searchPlaceholder')}
        onChange={changeQuery}
      />

      {failure === null
        ? null
        : (
          <div className={css.banner} role="alert">
            <span className={css.bannerText}>{failure}</span>
            <Button size="sm" variant="outline" onClick={retryLoad}>
              {t('retry')}
            </Button>
          </div>
        )}

      {rows.length === 0
        ? <p className={css.empty}>{sources.length === 0 ? t('emptyIndexes') : t('emptyDiscover')}</p>
        : rows.map(row => (
          <DiscoverRowItem
            key={`${row.url}/${row.entry.name}`}
            row={row}
            installed={row.entry.installation.status === 'installed' || installedNames.has(row.entry.name)}
            working={busy.has(`install:${row.entry.name}`)}
            onInstall={installOne}
            resolveText={resolveText}
            t={t}
          />
        ))}

      <section className={css.installed}>
        <div className={css.installedHead}>
          <h3 className={css.heading}>{t('installedTitle')}</h3>
          <p className={css.count}>
            {t('skillCount', { count: shown.length })}
            {' · '}
            {catalog?.scope?.preset === undefined
              ? t('scopeDirectory', { cwd: catalog?.scope?.cwd ?? '' })
              : t('scopeLine', { preset: catalog.scope.preset, cwd: catalog.scope.cwd ?? '' })}
          </p>
        </div>
        <Input
          icon={<IconSearchOutlineRegular size={16} />}
          className={css.search as string}
          value={visibleQuery}
          aria-label={t('filterVisible')}
          placeholder={t('filterVisible')}
          onChange={changeVisibleQuery}
        />
        {shown.length === 0
          ? <p className={css.empty}>{visible.length === 0 ? t('visibleEmpty') : t('emptyVisibleFilter')}</p>
          : shown.map(skill => (
            <InstalledSkillRow
              key={skill.name}
              skill={skill}
              busy={busy}
              onInvocation={changeInvocation}
              onEdit={openEdit}
              onUninstall={uninstallOne}
              onDelete={askDelete}
              t={t}
            />
          ))}
      </section>

      <section className={css.repositories}>
        <h3 className={css.heading}>{t('reposTitle')}</h3>
        {sources.length === 0
          ? <p className={css.empty}>{t('emptyIndexes')}</p>
          : sources.map(source => (
            <RepositoryRow
              key={source.url}
              source={source}
              busy={busy}
              onRemove={removeRepository}
              resolveText={resolveText}
              t={t}
            />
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
          onClose={closeEditor}
          onSubmit={handleEditorSubmit}
        />
      )}

      {deleting === null ? null : (
        <Modal
          open
          onClose={closeDeleteDialog}
          title={t('deleteTitle', { name: deleting.name })}
          closeLabel={t('close')}
          className={css.dialog as string}
          footer={(
            <>
              <Button variant="outline" disabled={busy.has(`delete:${deleting.name}`)} onClick={closeDeleteDialog}>
                {t('cancel')}
              </Button>
              <Button variant="primary" disabled={busy.has(`delete:${deleting.name}`)} onClick={confirmDeleteClick}>
                {t('deleteConfirm')}
              </Button>
            </>
          )}
        >
          <p className={css.dialogText}>{t('deleteDescription', { name: deleting.name })}</p>
          {deleteFailure === null ? null : <p className={css.dialogError} role="alert">{deleteFailure}</p>}
        </Modal>
      )}

      {repoDialog
        ? (
          <Modal
            open
            onClose={closeRepoDialog}
            title={t('addRepository')}
            closeLabel={t('cancel')}
            className={css.dialog as string}
            footer={(
              <>
                <Button variant="outline" onClick={closeRepoDialog}>{t('cancel')}</Button>
                <Button variant="primary" disabled={busy.has('repositories') || draft.trim() === ''} onClick={submitRepository}>
                  {t('add')}
                </Button>
              </>
            )}
          >
            <Input
              value={draft}
              aria-label={t('addRepository')}
              placeholder={t('addPlaceholder')}
              onChange={changeDraft}
            />
            {repoFailure === null ? null : <p className={css.dialogError} role="alert">{repoFailure}</p>}
          </Modal>
        )
        : null}
    </section>
  )
}

/** One discover row: name, labels, description, source, and its install action. */
function DiscoverRowItem({ row, installed, working, onInstall, resolveText, t }: {
  row: DiscoverRow
  installed: boolean
  working: boolean
  onInstall: (row: DiscoverRow) => void
  resolveText: (text: LocalizedText) => string
  t: TranslateNS<'connectors.skills'>
}): ReactNode {
  const handleInstall = useCallback((): void => { onInstall(row) }, [onInstall, row])
  return (
    <div className={css.row} data-skill={row.entry.name}>
      <span className={css.icon} aria-hidden="true"><IconSkillOutlineRegular size={20} /></span>
      <div className={css.main}>
        <span className={css.title}>
          {row.entry.name}
          {row.entry.labels.length === 0
            ? null
            : <span className={css.tags}>{row.entry.labels.map(label => <Tag key={label} tone="quiet">{label}</Tag>)}</span>}
        </span>
        <span className={css.description}>{resolveText(row.entry.description)}</span>
        <span className={css.meta}>{row.source}</span>
      </div>
      <div className={css.end}>
        <Button size="sm" disabled={installed || working} onClick={handleInstall}>
          {installed ? t('installed') : working ? t('installing') : t('install')}
        </Button>
      </div>
    </div>
  )
}

/** One installed or unmanaged skill row: metadata, invocation switches, and its action buttons. */
function InstalledSkillRow({ skill, busy, onInvocation, onEdit, onUninstall, onDelete, t }: {
  skill: VisibleSkill
  busy: ReadonlySet<string>
  onInvocation: (name: string, change: InvocationChange) => void
  onEdit: (skill: VisibleSkill) => void
  onUninstall: (name: string) => void
  onDelete: (skill: VisibleSkill) => void
  t: TranslateNS<'connectors.skills'>
}): ReactNode {
  const handleModelInvocable = useCallback((next: boolean): void => {
    onInvocation(skill.name, { modelInvocable: next })
  }, [onInvocation, skill.name])
  const handleUserInvocable = useCallback((next: boolean): void => {
    onInvocation(skill.name, { userInvocable: next })
  }, [onInvocation, skill.name])
  const handleEdit = useCallback((): void => { onEdit(skill) }, [onEdit, skill])
  const handleUninstall = useCallback((): void => { onUninstall(skill.name) }, [onUninstall, skill.name])
  const handleDelete = useCallback((): void => { onDelete(skill) }, [onDelete, skill])
  return (
    <div className={css.row} data-installed={skill.name}>
      <span className={css.icon} aria-hidden="true"><IconSkillOutlineRegular size={20} /></span>
      <div className={css.main}>
        <span className={css.title}>
          {skill.name}
          {skill.managed ? <span className={css.tags}><Tag tone="info">{t('installed')}</Tag></span> : null}
        </span>
        <span className={css.description}>{skill.description}</span>
        <span className={css.meta}>
          {t('source')}
          {' · '}
          {t(sourceKey(skill.source))}
          {' · '}
          {skill.provider}
        </span>
        {skill.managed
          ? (
            <div className={css.switches}>
              <label className={css.switchLabel}>
                <Switch
                  checked={skill.invocation.modelInvocable}
                  label={t('modelInvocable')}
                  disabled={busy.has(`invocation:${skill.name}`)}
                  onChange={handleModelInvocable}
                />
                <span>{t('modelInvocable')}</span>
              </label>
              <label className={css.switchLabel}>
                <Switch
                  checked={skill.invocation.userInvocable}
                  label={t('userInvocable')}
                  disabled={busy.has(`invocation:${skill.name}`)}
                  onChange={handleUserInvocable}
                />
                <span>{t('userInvocable')}</span>
              </label>
            </div>
          )
          : null}
      </div>
      <div className={css.end}>
        {skill.managed
          ? (
            <>
              {skill.writable
                ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy.has(`read:${skill.name}`) || busy.has(`update:${skill.name}`)}
                    onClick={handleEdit}
                  >
                    {t('editSkill')}
                  </Button>
                )
                : null}
              <Button
                size="sm"
                variant="outline"
                icon={<IconTrashOutlineRegular size={16} />}
                disabled={busy.has(`uninstall:${skill.name}`)}
                onClick={handleUninstall}
              >
                {t('uninstall')}
              </Button>
            </>
          )
          : skill.writable
            ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  icon={<IconEditOutlineRegular size={16} />}
                  disabled={busy.has(`read:${skill.name}`) || busy.has(`update:${skill.name}`)}
                  onClick={handleEdit}
                >
                  {t('editSkill')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  icon={<IconTrashOutlineRegular size={16} />}
                  disabled={busy.has(`delete:${skill.name}`)}
                  onClick={handleDelete}
                >
                  {t('deleteSkill')}
                </Button>
              </>
            )
            : null}
      </div>
    </div>
  )
}

/** One configured repository row with its remove action. */
function RepositoryRow({ source, busy, onRemove, resolveText, t }: {
  source: SkillIndexSummary
  busy: ReadonlySet<string>
  onRemove: (url: string) => void
  resolveText: (text: LocalizedText) => string
  t: TranslateNS<'connectors.skills'>
}): ReactNode {
  const handleRemove = useCallback((): void => { onRemove(source.url) }, [onRemove, source.url])
  return (
    <div className={css.row} data-repo={source.url}>
      <span className={css.icon} aria-hidden="true"><IconGlobeOutlineRegular size={20} /></span>
      <div className={css.main}>
        <span className={css.title}>{source.title === undefined ? source.url : resolveText(source.title)}</span>
        {source.error === undefined ? null : <span className={css.reason}>{source.error}</span>}
      </div>
      <div className={css.end}>
        <Button size="sm" variant="outline" disabled={busy.has('repositories')} onClick={handleRemove}>
          {t('remove')}
        </Button>
      </div>
    </div>
  )
}
