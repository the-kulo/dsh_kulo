// @vitest-environment jsdom
/** Sidebar git panel: chain binding, promotion, switching, and inline failures. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { IGitPanel, GitPanelView } from '@deepseek-ai/dsh-api-git-controller/client'
import type { GitBindInput, GitStatusView } from '@deepseek-ai/dsh-api-git-controller/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import { GitPanelBody } from '../src/client/git-panel/GitPanel.tsx'
import { en, type GitKey } from '../src/client/locales.ts'

const t: TranslateNS<'gitPanel'> = (key, params) => {
  const template = key in en ? en[key as GitKey] : key
  return template.replace(/\{(\w+)\}/g, (match, name) => String(params?.[name] ?? match))
}

const workspaceId = 'ws-1' as WorkspaceId

/** A git panel double whose snapshot can be replaced during a test. */
function makePanel(initial: GitPanelView): { panel: IGitPanel; setView: (view: GitPanelView) => void } {
  let snapshot = initial
  const listeners = new Set<() => void>()
  const panel: IGitPanel = {
    read: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    follow: vi.fn(),
    refresh: vi.fn(),
    bind: vi.fn(),
    unbind: vi.fn(),
    setAutoCommit: vi.fn(),
    setAutoPush: vi.fn(),
    setSessionFullAccess: vi.fn(),
    commit: vi.fn(),
    push: vi.fn(),
    promote: vi.fn(),
    checkoutBranch: vi.fn(),
    setBranches: vi.fn(),
  }
  return {
    panel,
    setView: (view) => {
      snapshot = view
      for (const listener of listeners) listener()
    },
  }
}

function statusView(binding?: GitStatusView['binding']): GitStatusView {
  return {
    bound: binding !== undefined,
    ...(binding === undefined ? {} : { binding }),
    clean: true,
    ahead: 0,
    behind: 0,
    changes: [],
    commits: [],
  }
}

function view(overrides: Partial<GitPanelView> = {}): GitPanelView {
  return {
    workspaceId,
    status: 'ready',
    view: statusView({
      remote: 'git@github.com:org/repo.git',
      branches: ['feature', 'verify', 'stable'],
      activeBranch: 'feature',
      autoCommit: true,
      autoPush: false,
      sessionFullAccess: true,
      boundAt: '2026-01-01T00:00:00.000Z',
    }),
    error: undefined,
    ...overrides,
  }
}

function bindInput(overrides: Partial<GitBindInput> = {}): GitBindInput {
  return {
    remote: 'git@github.com:org/repo.git',
    branch: 'feature',
    branches: ['feature', 'verify', 'stable'],
    autoCommit: true,
    autoPush: false,
    ...overrides,
  }
}

afterEach(cleanup)

describe('GitPanelBody binding form', () => {
  it('binds the comma-separated chain with its first entry as the checkout branch', () => {
    const { panel } = makePanel({ workspaceId, status: 'ready', view: statusView(), error: undefined })

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    fireEvent.change(screen.getByPlaceholderText(en['unbound.remotePlaceholder']), {
      target: { value: 'git@github.com:org/repo.git' },
    })
    fireEvent.change(screen.getByPlaceholderText(en['unbound.branchChainPlaceholder']), {
      target: { value: 'feature, verify, stable' },
    })
    fireEvent.click(screen.getByRole('button', { name: en['unbound.bind'] }))

    expect(panel.bind).toHaveBeenCalledWith(bindInput())
  })

  it('drops blank and duplicated chain entries before binding', () => {
    const { panel } = makePanel({ workspaceId, status: 'ready', view: statusView(), error: undefined })

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    fireEvent.change(screen.getByPlaceholderText(en['unbound.remotePlaceholder']), {
      target: { value: 'git@github.com:org/repo.git' },
    })
    fireEvent.change(screen.getByPlaceholderText(en['unbound.branchChainPlaceholder']), {
      target: { value: 'feature,, feature, verify' },
    })
    fireEvent.click(screen.getByRole('button', { name: en['unbound.bind'] }))

    expect(panel.bind).toHaveBeenCalledWith(bindInput({ branches: ['feature', 'verify'] }))
  })

  it('reports a failed bind on the form without hiding it', () => {
    const { panel } = makePanel({
      workspaceId,
      status: 'error',
      view: statusView(),
      error: 'git bind failed: git/command-failed',
    })

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    expect(screen.getByRole('alert').textContent).toContain('git/command-failed')
    expect(screen.getByRole('button', { name: en['unbound.bind'] })).toBeTruthy()
  })
})

describe('GitPanelBody bound view', () => {
  it('shows the promotion chain with the active branch highlighted', () => {
    const { panel } = makePanel(view())

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    expect(screen.getAllByText('feature').length).toBeGreaterThan(0)
    expect(screen.getAllByText('verify').length).toBeGreaterThan(0)
    expect(screen.getAllByText('stable').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: t('promoteTo', { branch: 'verify' }) })).toBeTruthy()
  })

  it('hides promotion when the active branch is the last chain entry', () => {
    const { panel } = makePanel(view({
      view: statusView({
        remote: 'git@github.com:org/repo.git',
        branches: ['feature', 'verify'],
        activeBranch: 'verify',
        autoCommit: true,
        autoPush: false,
        sessionFullAccess: true,
        boundAt: '2026-01-01T00:00:00.000Z',
      }),
    }))

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    expect(screen.queryByRole('button', { name: /Promote/ })).toBeNull()
  })

  it('promotes through the panel service', () => {
    const { panel } = makePanel(view())

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    fireEvent.click(screen.getByRole('button', { name: t('promoteTo', { branch: 'verify' }) }))

    expect(panel.promote).toHaveBeenCalledTimes(1)
  })

  it('pushes the active branch through the panel service', () => {
    const { panel } = makePanel(view())

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    fireEvent.click(screen.getByRole('button', { name: en.push }))

    expect(panel.push).toHaveBeenCalledTimes(1)
  })

  it('checks out another chain branch from the switch menu', () => {
    const { panel } = makePanel(view())

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    fireEvent.click(screen.getByRole('button', { name: new RegExp(t('switchBranch')) }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'verify' }))

    expect(panel.checkoutBranch).toHaveBeenCalledWith('verify')
  })

  it('reports a failed command inline instead of replacing the panel', () => {
    const { panel } = makePanel(view({ status: 'error', error: 'git promote failed: git/promotion-conflict' }))

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    expect(screen.getByRole('alert').textContent).toContain('git/promotion-conflict')
    expect(screen.getByRole('button', { name: t('promoteTo', { branch: 'verify' }) })).toBeTruthy()
  })

  it('uses the dedicated error screen only when no status view exists yet', () => {
    const { panel } = makePanel({ workspaceId, status: 'error', view: undefined, error: 'git stream failed' })

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    expect(screen.getByRole('button', { name: en.retry })).toBeTruthy()
  })

  it('offers no commit bar while the tree is clean', () => {
    const { panel } = makePanel(view())

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    expect(screen.queryByLabelText(en.commit)).toBeNull()
  })

  it('commits the working tree with the typed message and clears the input', async () => {
    const { panel } = makePanel(view({
      view: {
        bound: true,
        binding: {
          remote: 'git@github.com:org/repo.git',
          branches: ['feature'],
          activeBranch: 'feature',
          autoCommit: true,
          autoPush: false,
          sessionFullAccess: true,
          boundAt: '2026-01-01T00:00:00.000Z',
        },
        clean: false,
        ahead: 0,
        behind: 0,
        changes: [{ path: 'a.ts', state: 'modified', staged: false }],
        commits: [],
      },
    }))
    ;(panel.commit as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)

    render(<GitPanelBody gitPanel={panel} workspaceId={workspaceId} t={t} />)

    fireEvent.change(screen.getByLabelText(en.commit), { target: { value: 'fix the retry' } })
    fireEvent.click(screen.getByRole('button', { name: en.commit }))

    await vi.waitFor(() => expect((screen.getByLabelText(en.commit) as HTMLInputElement).value).toBe(''))
    expect(panel.commit).toHaveBeenCalledWith('fix the retry')
  })
})
