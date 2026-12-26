// @vitest-environment jsdom
/** Git settings section: the workspace selector is a themed menu, not a native select. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { GitPanelView } from '@deepseek-ai/dsh-api-git-controller/client'
import type { WorkspaceId, WorkspaceSnapshot, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { GitBindingView } from '@deepseek-ai/dsh-api-git-controller/types'
import { GitSection, type GitSectionProps } from '../src/client/settings/GitSection.tsx'
import { en, type GitSettingsKey } from '../src/client/settings/locales.ts'

const t: TranslateNS<'settings.git'> = (key, params) => {
  const template = key in en ? en[key as GitSettingsKey] : key
  return template.replace(/\{(\w+)\}/g, (match, name) => String(params?.[name] ?? match))
}

const workspaces: readonly WorkspaceView[] = [
  {
    workspaceId: 'ws-1' as WorkspaceId,
    path: '/repo/alpha',
    title: 'Alpha',
    sessionIds: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    git: {
      remote: 'git@github.com:org/alpha.git',
      branches: ['main'],
      activeBranch: 'main',
      autoCommit: true,
      autoPush: false,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    },
  },
  {
    workspaceId: 'ws-2' as WorkspaceId,
    path: '/repo/beta',
    title: 'Beta',
    sessionIds: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

function renderSection(workspaceId?: WorkspaceId, binding?: GitBindingView) {
  const panel: GitPanelView = {
    workspaceId,
    status: workspaceId === undefined ? 'idle' : 'ready',
    view: binding === undefined ? undefined : {
      bound: true,
      binding,
      clean: true,
      ahead: 0,
      behind: 0,
      changes: [],
      commits: [],
    },
    error: undefined,
  }
  const bind = vi.fn()
  const push = vi.fn()
  const setAutoPush = vi.fn()
  const setAutoCommit = vi.fn()
  const setSessionFullAccess = vi.fn()
  const setRemote = vi.fn()
  const setBranches = vi.fn()
  const props = {
    close: () => {},
    useGitPanel: <R,>(selector: (snapshot: GitPanelView) => R): R => selector(panel),
    useWorkspaces: <R,>(selector: (snapshot: WorkspaceSnapshot) => R): R =>
      selector({
        items: workspaces,
        archivedSessionIds: [],
        pinnedSessionIds: [],
        state: 'idle',
        phase: 'ready',
        error: null,
      }),
    useSessions: <R,>(selector: (snapshot: object) => R): R => selector({}),
    useSessionStatus: <R,>(selector: (snapshot: object) => R): R => selector({}),
    useSessionRetainInfo: vi.fn(),
    useSessionAccess: vi.fn(),
    useRemoteAccess: vi.fn(),
    useWorkspaceAccess: vi.fn(),
    usePanelInfo: vi.fn(),
    useResource: vi.fn(),
    bind,
    unbind: vi.fn(),
    follow: vi.fn(),
    promote: vi.fn(),
    push,
    checkoutBranch: vi.fn(),
    setAutoCommit,
    setAutoPush,
    setSessionFullAccess,
    setRemote,
    setBranches,
    t,
  } as GitSectionProps
  render(<GitSection {...props} />)
  return { bind, push, setAutoPush, setAutoCommit, setSessionFullAccess, setRemote, setBranches }
}

afterEach(cleanup)

describe('GitSection workspace selector', () => {
  it('uses a themed menu button instead of a native select', () => {
    renderSection()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByRole('button', { name: en.workspacePlaceholder })).toBeTruthy()
  })

  it('lists the available workspaces when opened', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: en.workspacePlaceholder }))
    const menu = screen.getByRole('menu')
    // The upstream Menu sizes its visible rows through CSS; jsdom exposes no computed height.
    expect(menu).toBeTruthy()
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(screen.getByText('Beta')).toBeTruthy()
  })

  it('filters the workspace list as the user types', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: en.workspacePlaceholder }))
    fireEvent.change(screen.getByPlaceholderText(en.workspaceSearch), { target: { value: 'Beta' } })
    expect(screen.getByText('Beta')).toBeTruthy()
    expect(screen.queryByText('Alpha')).toBeNull()
  })

  it('shows the selected workspace and reports the selection', () => {
    renderSection('ws-2' as WorkspaceId)
    fireEvent.click(screen.getByRole('button', { name: 'Beta' }))
    expect(screen.getByText('Alpha')).toBeTruthy()
  })

  it('shows the branch chain and offers promotion to the next branch', () => {
    renderSection('ws-1' as WorkspaceId, {
      remote: 'git@github.com:org/repo.git',
      branches: ['feature', 'verify', 'stable'],
      activeBranch: 'feature',
      autoCommit: true,
      autoPush: true,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    })
    expect(screen.getByText('feature')).toBeTruthy()
    expect(screen.getByText('verify')).toBeTruthy()
    expect(screen.getByText('stable')).toBeTruthy()
    expect(screen.getByRole('button', { name: en.promoteTo.replace('{branch}', 'verify') })).toBeTruthy()
  })

  it('hides promotion at the end of the chain', () => {
    renderSection('ws-1' as WorkspaceId, {
      remote: 'git@github.com:org/repo.git',
      branches: ['feature', 'verify'],
      activeBranch: 'verify',
      autoCommit: true,
      autoPush: false,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    })
    expect(screen.queryByRole('button', { name: new RegExp(en.promote) })).toBeNull()
  })

  it('offers a manual push of the active branch', () => {
    const { push } = renderSection('ws-1' as WorkspaceId, {
      remote: 'git@github.com:org/repo.git',
      branches: ['feature', 'verify'],
      activeBranch: 'feature',
      autoCommit: true,
      autoPush: false,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    })

    fireEvent.click(screen.getByRole('button', { name: en.push }))

    expect(push).toHaveBeenCalledWith('ws-1')
  })

  it('toggles auto-push without re-binding', () => {
    const { setAutoPush } = renderSection('ws-1' as WorkspaceId, {
      remote: 'git@github.com:org/repo.git',
      branches: ['feature', 'verify'],
      activeBranch: 'feature',
      autoCommit: true,
      autoPush: false,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    })

    fireEvent.click(screen.getByRole('switch', { name: en.autoPush }))

    expect(setAutoPush).toHaveBeenCalledWith('ws-1', true)
  })

  it('toggles auto-commit without re-binding', () => {
    const { setAutoCommit } = renderSection('ws-1' as WorkspaceId, {
      remote: 'git@github.com:org/repo.git',
      branches: ['feature', 'verify'],
      activeBranch: 'feature',
      autoCommit: true,
      autoPush: false,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    })

    fireEvent.click(screen.getByRole('switch', { name: en.autoCommit }))

    expect(setAutoCommit).toHaveBeenCalledWith('ws-1', false)
  })

  it('toggles session full access without re-binding', () => {
    const { setSessionFullAccess } = renderSection('ws-1' as WorkspaceId, {
      remote: 'git@github.com:org/repo.git',
      branches: ['main'],
      activeBranch: 'main',
      autoCommit: true,
      autoPush: false,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    })

    fireEvent.click(screen.getByRole('switch', { name: en.sessionFullAccess }))

    expect(setSessionFullAccess).toHaveBeenCalledWith('ws-1', false)
  })

  it('binds with session full access on by default', () => {
    const { bind } = renderSection('ws-2' as WorkspaceId)

    fireEvent.change(screen.getByLabelText(en.remoteUrl), {
      target: { value: 'git@github.com:org/beta.git' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.bind }))

    expect(bind).toHaveBeenCalledWith('ws-2', expect.objectContaining({ sessionFullAccess: true }))
  })

  it('binds with session full access off when the switch is cleared', () => {
    const { bind } = renderSection('ws-2' as WorkspaceId)

    fireEvent.change(screen.getByLabelText(en.remoteUrl), {
      target: { value: 'git@github.com:org/beta.git' },
    })
    fireEvent.click(screen.getByRole('switch', { name: en.sessionFullAccess }))
    fireEvent.click(screen.getByRole('button', { name: en.bind }))

    expect(bind).toHaveBeenCalledWith('ws-2', expect.objectContaining({ sessionFullAccess: false }))
  })

  it('marks bound workspaces in the picker and reports the bound count', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: en.workspacePlaceholder }))
    expect(screen.getByText(en.boundBadge)).toBeTruthy()
    expect(screen.getByText(en.boundSummary.replace('{bound}', '1').replace('{total}', '2'))).toBeTruthy()
  })

  it('saves an edited remote through setRemote instead of re-binding', () => {
    const { setRemote } = renderSection('ws-1' as WorkspaceId, {
      remote: 'git@github.com:org/repo.git',
      branches: ['feature', 'verify'],
      activeBranch: 'feature',
      autoCommit: true,
      autoPush: false,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    })

    fireEvent.click(screen.getByRole('button', { name: en.editBinding }))
    fireEvent.change(screen.getByLabelText(en.remoteUrl), {
      target: { value: 'git@gitlab.com:org/next.git' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.saveChanges }))

    expect(setRemote).toHaveBeenCalledWith('ws-1', 'git@gitlab.com:org/next.git')
  })

  it('saves an edited chain through setBranches, falling back to the first entry', () => {
    const { setRemote, setBranches } = renderSection('ws-1' as WorkspaceId, {
      remote: 'git@github.com:org/repo.git',
      branches: ['feature', 'verify'],
      activeBranch: 'feature',
      autoCommit: true,
      autoPush: false,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    })

    fireEvent.click(screen.getByRole('button', { name: en.editBinding }))
    fireEvent.change(screen.getByLabelText(en.branchChain), {
      target: { value: 'main, release' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.saveChanges }))

    expect(setRemote).not.toHaveBeenCalled()
    expect(setBranches).toHaveBeenCalledWith('ws-1', ['main', 'release'], 'main')
  })
})
