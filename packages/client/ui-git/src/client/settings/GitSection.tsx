/** Git binding settings section: workspace picker with binding badges, non-destructive binding editing, and the bind form. */
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import clsx from 'clsx'
import { Button, IconChevronDownOutlineRegular, Input, Menu, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Provides the global `useWorkspaces` selector hook this section binds from.
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { GitPanelView } from '@deepseek-ai/dsh-api-git-controller/client'
import type { GitBindInput } from '@deepseek-ai/dsh-api-git-controller/types'
import css from './GitSection.module.css'

/** Observable snapshot for the hooks compartment. */
interface ObservableSnapshot<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

/** Injected services and callbacks. */
export interface GitSectionInjected {
  hooks: {
    gitPanel: ObservableSnapshot<GitPanelView>
  }
  bind: (workspaceId: WorkspaceId, input: GitBindInput) => Promise<void>
  unbind: (workspaceId: WorkspaceId) => Promise<void>
  follow: (workspaceId: WorkspaceId) => Promise<void>
  promote: (workspaceId: WorkspaceId) => Promise<void>
  push: (workspaceId: WorkspaceId) => Promise<void>
  checkoutBranch: (workspaceId: WorkspaceId, branch: string) => Promise<void>
  setAutoCommit: (workspaceId: WorkspaceId, autoCommit: boolean) => Promise<void>
  setAutoPush: (workspaceId: WorkspaceId, autoPush: boolean) => Promise<void>
  setSessionFullAccess: (workspaceId: WorkspaceId, sessionFullAccess: boolean) => Promise<void>
  setRemote: (workspaceId: WorkspaceId, remote: string) => Promise<void>
  setBranches: (workspaceId: WorkspaceId, branches: readonly string[], activeBranch: string) => Promise<void>
}

/** Props assembled by the settings renderer. */
export type GitSectionProps =
  & PropsRuntime<'settings.section'>
  & PropsLocale<'settings.git'>
  & InjectFace<GitSectionInjected>

const DEFAULT_BRANCH = 'main'
const REMOTE_REGEX = /^\S+$/u
/** Rows the workspace picker shows before the list scrolls. */
const WORKSPACE_VISIBLE_ROWS = 5

/** Stable content key of a binding, so form syncs fire only on real changes. */
function bindingKey(binding: NonNullable<GitPanelView['view']>['binding']): string {
  if (binding === undefined) return ''
  return [
    binding.remote,
    binding.branches.join(','),
    binding.activeBranch,
    String(binding.autoCommit),
    String(binding.autoPush),
    String(binding.sessionFullAccess),
    binding.boundAt,
  ].join('|')
}

/**
 * Render the git binding settings section.
 * @param props - injected hooks, callbacks, locale, and close.
 * @returns the settings section element.
 */
export function GitSection({
  useGitPanel, useWorkspaces, bind, unbind, follow, promote, push, checkoutBranch,
  setAutoCommit, setAutoPush, setSessionFullAccess, setRemote, setBranches, t,
}: GitSectionProps) {
  const panel = useGitPanel(s => s)
  const workspacesState = useWorkspaces(s => s)

  const [workspaceId, setWorkspaceId] = useState<WorkspaceId | undefined>(panel.workspaceId)
  const [remote, setRemoteField] = useState('')
  const [branchChain, setBranchChain] = useState(DEFAULT_BRANCH)
  const [autoCommit, setAutoCommitField] = useState(true)
  const [pushEnabled, setPushEnabled] = useState(false)
  const [sessionFullAccess, setSessionFullAccessField] = useState(true)
  const [editing, setEditing] = useState(false)
  const [inFlight, setInFlight] = useState(false)
  const [localError, setLocalError] = useState('')
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [workspaceFilter, setWorkspaceFilter] = useState('')
  const [branchMenuOpen, setBranchMenuOpen] = useState(false)
  const selectorRef = useRef<HTMLButtonElement>(null)
  const branchRef = useRef<HTMLButtonElement>(null)

  // Follow the selected workspace on the Host. The injected callbacks get a new
  // identity on every render, so the effect must read them through a ref —
  // depending on `follow` directly would reopen the watch stream on every
  // render and loop.
  const followRef = useRef(follow)
  followRef.current = follow
  useEffect(() => {
    if (workspaceId === undefined) return
    void followRef.current(workspaceId)
  }, [workspaceId])

  // Sync form fields from the panel binding when it arrives (and we aren't editing).
  const binding = panel.view?.binding
  const lastSyncedRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (editing || binding === undefined) return
    const key = bindingKey(binding)
    if (lastSyncedRef.current === key) return
    lastSyncedRef.current = key
    setRemoteField(binding.remote)
    setBranchChain(binding.branches.join(', '))
    setAutoCommitField(binding.autoCommit)
    setPushEnabled(binding.autoPush)
    setSessionFullAccessField(binding.sessionFullAccess)
  }, [binding, editing])

  const workspaceItems = useMemo(() => {
    const items = workspacesState.items ?? []
    return items
  }, [workspacesState.items])

  const selectedWorkspace = useMemo(() =>
    workspaceItems.find(w => w.workspaceId === workspaceId),
  [workspaceItems, workspaceId])

  const filteredWorkspaces = useMemo(() => {
    const query = workspaceFilter.trim().toLowerCase()
    if (query === '') return workspaceItems
    return workspaceItems.filter(w => w.title.toLowerCase().includes(query))
  }, [workspaceItems, workspaceFilter])

  const boundCount = useMemo(
    () => workspaceItems.filter(w => w.git !== undefined).length,
    [workspaceItems],
  )

  // Compute the display error: panel error (Host-refused) or local validation.
  const error = panel.error ?? localError

  const clearError = useCallback(() => {
    setLocalError('')
  }, [])

  const selectWorkspace = useCallback((nextId: string) => {
    selectorRef.current?.focus({ preventScroll: true })
    setWorkspaceMenuOpen(false)
    setWorkspaceId(nextId as WorkspaceId)
    setEditing(false)
    setLocalError('')
  }, [])

  const validate = useCallback((): boolean => {
    if (!REMOTE_REGEX.test(remote.trim())) {
      setLocalError(t('remoteRequired'))
      return false
    }
    return true
  }, [remote, t])

  /** Split the comma-separated chain, trimming and dropping duplicates. */
  const parseBranches = useCallback((): readonly string[] => {
    const seen = new Set<string>()
    const branches: string[] = []
    for (const part of branchChain.split(',')) {
      const branch = part.trim()
      if (branch === '' || seen.has(branch)) continue
      seen.add(branch)
      branches.push(branch)
    }
    return branches
  }, [branchChain])

  const handleBind = useCallback(async () => {
    if (workspaceId === undefined) return
    clearError()
    if (!validate()) return
    const branches = parseBranches()
    setInFlight(true)
    try {
      await bind(workspaceId, {
        remote: remote.trim(),
        branch: branches[0] ?? DEFAULT_BRANCH,
        branches: branches.length > 0 ? branches : [DEFAULT_BRANCH],
        autoCommit,
        autoPush: pushEnabled,
        sessionFullAccess,
      })
      setEditing(false)
    } catch (err) {
      setLocalError(`${t('bindFailed')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setInFlight(false)
    }
  }, [workspaceId, remote, parseBranches, autoCommit, pushEnabled, sessionFullAccess, bind, clearError, t, validate])

  const handleUnbind = useCallback(async () => {
    if (workspaceId === undefined) return
    clearError()
    setInFlight(true)
    try {
      await unbind(workspaceId)
    } catch (err) {
      setLocalError(`${t('unbindFailed')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setInFlight(false)
    }
  }, [workspaceId, unbind, clearError, t])

  const handleEdit = useCallback(() => {
    if (binding !== undefined) {
      setRemoteField(binding.remote)
      setBranchChain(binding.branches.join(', '))
      setAutoCommitField(binding.autoCommit)
      setPushEnabled(binding.autoPush)
      setSessionFullAccessField(binding.sessionFullAccess)
    }
    setEditing(true)
    clearError()
  }, [binding, clearError])

  const handleCancelEdit = useCallback(() => {
    setEditing(false)
    clearError()
  }, [clearError])

  /**
   * Save an edited binding without re-binding: only the fields that actually
   * changed dispatch a dedicated update, so no branch is checked out and the
   * promotion chain edits go through the chain verb.
   */
  const handleSaveEdit = useCallback(async () => {
    if (workspaceId === undefined || binding === undefined) return
    clearError()
    const nextRemote = remote.trim()
    if (!REMOTE_REGEX.test(nextRemote)) {
      setLocalError(t('remoteRequired'))
      return
    }
    const branches = parseBranches()
    if (branches.length === 0) {
      setLocalError(t('chainRequired'))
      return
    }
    setInFlight(true)
    try {
      if (nextRemote !== binding.remote) {
        await setRemote(workspaceId, nextRemote)
      }
      const nextActive = branches.includes(binding.activeBranch) ? binding.activeBranch : branches[0] ?? binding.activeBranch
      if (branches.join('|') !== binding.branches.join('|') || nextActive !== binding.activeBranch) {
        await setBranches(workspaceId, branches, nextActive)
      }
      setEditing(false)
    } catch (err) {
      setLocalError(`${t('policyFailed')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setInFlight(false)
    }
  }, [workspaceId, binding, remote, parseBranches, setRemote, setBranches, clearError, t])

  const handlePromote = useCallback(async () => {
    if (workspaceId === undefined) return
    clearError()
    setInFlight(true)
    try {
      await promote(workspaceId)
    } catch (err) {
      setLocalError(`${t('promoteFailed')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setInFlight(false)
    }
  }, [workspaceId, promote, clearError, t])

  const handlePush = useCallback(async () => {
    if (workspaceId === undefined) return
    clearError()
    setInFlight(true)
    try {
      await push(workspaceId)
    } catch (err) {
      setLocalError(`${t('pushFailed')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setInFlight(false)
    }
  }, [workspaceId, push, clearError, t])

  const handleSetAutoCommit = useCallback(async (next: boolean) => {
    if (workspaceId === undefined) return
    clearError()
    setInFlight(true)
    try {
      await setAutoCommit(workspaceId, next)
    } catch (err) {
      setLocalError(`${t('policyFailed')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setInFlight(false)
    }
  }, [workspaceId, setAutoCommit, clearError, t])

  const handleSetAutoPush = useCallback(async (next: boolean) => {
    if (workspaceId === undefined) return
    clearError()
    setInFlight(true)
    try {
      await setAutoPush(workspaceId, next)
    } catch (err) {
      setLocalError(`${t('policyFailed')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setInFlight(false)
    }
  }, [workspaceId, setAutoPush, clearError, t])

  const handleSetSessionFullAccess = useCallback(async (next: boolean) => {
    if (workspaceId === undefined) return
    clearError()
    setInFlight(true)
    try {
      await setSessionFullAccess(workspaceId, next)
    } catch (err) {
      setLocalError(`${t('policyFailed')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setInFlight(false)
    }
  }, [workspaceId, setSessionFullAccess, clearError, t])

  const handleCheckout = useCallback(async (branch: string) => {
    if (workspaceId === undefined) return
    branchRef.current?.focus({ preventScroll: true })
    setBranchMenuOpen(false)
    clearError()
    setInFlight(true)
    try {
      await checkoutBranch(workspaceId, branch)
    } catch (err) {
      setLocalError(`${t('switchBranch')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setInFlight(false)
    }
  }, [workspaceId, checkoutBranch, clearError, t])

  const isBound = panel.view?.bound === true
  const showForm = !isBound || editing
  const showBinding = isBound && !editing
  const disabled = inFlight || panel.status === 'loading' || workspaceId === undefined
  const branches = binding?.branches ?? []
  const nextBranch = binding === undefined
    ? undefined
    : branches[branches.indexOf(binding.activeBranch) + 1]

  const closeWorkspaceMenu = useCallback((): void => { setWorkspaceMenuOpen(false) }, [])
  const closeBranchMenu = useCallback((): void => { setBranchMenuOpen(false) }, [])
  const selectCheckout = useCallback((id: string): void => { void handleCheckout(id) }, [handleCheckout])
  const toggleAutoCommit = useCallback((value: boolean): void => { void handleSetAutoCommit(value) }, [handleSetAutoCommit])
  const toggleAutoPush = useCallback((value: boolean): void => { void handleSetAutoPush(value) }, [handleSetAutoPush])
  const toggleSessionFullAccess = useCallback(
    (value: boolean): void => { void handleSetSessionFullAccess(value) },
    [handleSetSessionFullAccess],
  )
  const changeRemoteField = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setRemoteField(event.target.value)
    clearError()
  }, [clearError])
  const changeBranchChain = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setBranchChain(event.target.value)
    clearError()
  }, [clearError])
  const changeAutoCommitField = useCallback((value: boolean): void => { setAutoCommitField(value) }, [])
  const changePushField = useCallback((value: boolean): void => { setPushEnabled(value) }, [])
  const changeSessionFullAccessField = useCallback((value: boolean): void => { setSessionFullAccessField(value) }, [])

  return (
    <section className={css.section}>
      <h2 className={css.title}>{t('title')}</h2>
      <p className={css.intro}>{t('sectionIntro')}</p>

      {/* Workspace selector */}
      <div className={css.field}>
        <label className={css.label}>{t('workspaceSelect')}</label>
        <Menu
          open={workspaceMenuOpen}
          onClose={closeWorkspaceMenu}
          items={filteredWorkspaces.map(w => ({
            id: w.workspaceId,
            label: (
              <span className={css.pickerLabel}>
                {w.title}
                {w.git !== undefined && <span className={css.boundBadge}>{t('boundBadge')}</span>}
              </span>
            ),
          }))}
          selectedId={workspaceId}
          onSelect={selectWorkspace}
          align="start"
          portal
          maxVisibleRows={WORKSPACE_VISIBLE_ROWS}
          search={{
            label: t('workspaceSearch'),
            value: workspaceFilter,
            onChange: setWorkspaceFilter,
          }}
          anchor={(
            <button
              ref={selectorRef}
              type="button"
              className={css.selector}
              aria-haspopup="menu"
              aria-expanded={workspaceMenuOpen}
              onClick={() => { setWorkspaceMenuOpen(v => !v) }}
              disabled={inFlight}
            >
              {selectedWorkspace?.title ?? t('workspacePlaceholder')}
              <IconChevronDownOutlineRegular className={css.chevron} />
            </button>
          )}
        />
      </div>

      {workspaceItems.length > 0 && (
        <p className={css.boundSummary}>
          {t('boundSummary').replace('{bound}', String(boundCount)).replace('{total}', String(workspaceItems.length))}
        </p>
      )}

      {workspaceId === undefined ? (
        <p className={css.hint}>{t('noWorkspaceHint')}</p>
      ) : selectedWorkspace !== undefined ? (
        <p className={css.workspacePath}>{selectedWorkspace.path}</p>
      ) : null}

      {/* Error surface */}
      {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}

      {/* Current binding display */}
      {showBinding && binding !== undefined ? (
        <div className={css.bindingDisplay}>
          <p className={css.bindingText}>
            {t('boundTo').replace('{remote}', binding.remote).replace('{branch}', binding.activeBranch)}
          </p>
          <div className={css.chain} aria-label={t('branchChain')}>
            {branches.map((branch, index) => (
              <span key={branch} className={clsx(css.chainItem, branch === binding.activeBranch && css.chainActive)}>
                {index > 0 ? <span className={css.chainArrow} aria-hidden="true">→</span> : null}
                {branch}
              </span>
            ))}
          </div>
          <div className={css.field}>
            <Switch
              checked={binding.autoCommit}
              onChange={toggleAutoCommit}
              label={t('autoCommit')}
              disabled={disabled}
            />
            <p className={css.hint}>{t('autoCommitHint')}</p>
          </div>
          <div className={css.field}>
            <Switch
              checked={binding.autoPush}
              onChange={toggleAutoPush}
              label={t('autoPush')}
              disabled={disabled}
            />
            <p className={css.hint}>{t('autoPushHint')}</p>
          </div>
          <div className={css.field}>
            <Switch
              checked={binding.sessionFullAccess}
              onChange={toggleSessionFullAccess}
              label={t('sessionFullAccess')}
              disabled={disabled}
            />
            <p className={css.hint}>{t('sessionFullAccessHint')}</p>
          </div>
          <p className={css.bindingMeta}>
            {t('boundAt')}: {new Date(binding.boundAt).toLocaleString()}
          </p>
          <div className={css.bindingActions}>
            {nextBranch !== undefined ? (
              <Button variant="primary" size="sm" onClick={handlePromote} disabled={disabled}>
                {t('promoteTo').replace('{branch}', nextBranch)}
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={handlePush} disabled={disabled}>
              {t('push')}
            </Button>
            <Menu
              open={branchMenuOpen}
              onClose={closeBranchMenu}
              items={branches.map(branch => ({ id: branch, label: branch }))}
              selectedId={binding.activeBranch}
              onSelect={selectCheckout}
              align="start"
              portal
              anchor={(
                <button
                  ref={branchRef}
                  type="button"
                  className={css.branchSwitch}
                  aria-haspopup="menu"
                  aria-expanded={branchMenuOpen}
                  onClick={() => { setBranchMenuOpen(v => !v) }}
                  disabled={disabled}
                >
                  {t('switchBranch')}: {binding.activeBranch}
                  <IconChevronDownOutlineRegular className={css.chevron} />
                </button>
              )}
            />
            <Button variant="outline" size="sm" onClick={handleEdit} disabled={disabled}>
              {t('editBinding')}
            </Button>
            <Button variant="outline" size="sm" onClick={handleUnbind} disabled={disabled}>
              {t('unbind')}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Bind form: initial binding of an unbound workspace, or field editing of a bound one */}
      {showForm ? (
        <div className={css.form}>
          {!isBound ? <p className={css.hint}>{t('bindFormHint')}</p> : null}
          <div className={css.field}>
            <label className={css.label} htmlFor="git-remote-url">{t('remoteUrl')}</label>
            <Input
              id="git-remote-url"
              className={css.textInput as string}
              placeholder={t('remoteUrlPlaceholder')}
              value={remote}
              onChange={changeRemoteField}
              disabled={disabled}
            />
          </div>

          <div className={css.field}>
            <label className={css.label} htmlFor="git-branch-chain">{t('branchChain')}</label>
            <Input
              id="git-branch-chain"
              className={css.textInput as string}
              placeholder={t('branchChainPlaceholder')}
              value={branchChain}
              onChange={changeBranchChain}
              disabled={disabled}
            />
            <p className={css.hint}>{isBound ? t('branchChainEditHint') : t('branchChainHint')}</p>
          </div>

          {!isBound ? (
            <>
              <div className={css.field}>
                <Switch
                  checked={autoCommit}
                  onChange={changeAutoCommitField}
                  label={t('autoCommit')}
                  disabled={disabled}
                />
                <p className={css.hint}>{t('autoCommitHint')}</p>
              </div>

              <div className={css.field}>
                <Switch
                  checked={pushEnabled}
                  onChange={changePushField}
                  label={t('autoPush')}
                  disabled={disabled}
                />
                <p className={css.hint}>{t('autoPushHint')}</p>
              </div>

              <div className={css.field}>
                <Switch
                  checked={sessionFullAccess}
                  onChange={changeSessionFullAccessField}
                  label={t('sessionFullAccess')}
                  disabled={disabled}
                />
                <p className={css.hint}>{t('sessionFullAccessHint')}</p>
              </div>
            </>
          ) : null}

          <div className={css.formActions}>
            {isBound ? (
              <Button variant="primary" size="md" onClick={handleSaveEdit} disabled={disabled}>
                {inFlight ? t('loading') : t('saveChanges')}
              </Button>
            ) : (
              <Button variant="primary" size="md" onClick={handleBind} disabled={disabled}>
                {inFlight ? t('loading') : t('bind')}
              </Button>
            )}
            {editing ? (
              <Button variant="ghost" size="md" onClick={handleCancelEdit} disabled={inFlight}>
                {t('cancelEdit')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  )
}
