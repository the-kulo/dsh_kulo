// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DirectoryFlowOwnerProps } from '@deepseek-ai/dsh-client-ui-zone-shell/client'
import { SecureZone, type SecureZoneProps } from '../src/client/SecureZone.tsx'

vi.mock('../src/client/SecureZoneTree.tsx', () => ({ SecureZoneTree: () => null }))

afterEach(() => { cleanup() })

describe('SecureZone folder picker', () => {
  it('opens one flow per request and reopens after a successful pick', async () => {
    let directoryOwner: DirectoryFlowOwnerProps | undefined
    let openRequests = 0
    let wasOpen = false
    const renderSlot = vi.fn((_key: string, owner: DirectoryFlowOwnerProps) => {
      directoryOwner = owner
      if (owner.open && !wasOpen) openRequests += 1
      wasOpen = owner.open
      return null
    })
    const registerSecureDir = vi.fn().mockResolvedValue(true)
    const sessions = { ids: [], byId: {}, phase: 'ready' }
    const view = { orderBy: 'updated', archivedFilter: 'default', query: '' }
    const props = {
      wide: true,
      expandSidebar: vi.fn(),
      renderSlot,
      useActiveZone: <S,>(selector: (zone: string) => S): S => selector('secure'),
      setActiveZone: vi.fn(),
      useSessions: <S,>(selector: (state: typeof sessions) => S): S => selector(sessions),
      useSessionStatus: <S,>(selector: (state: object) => S): S => selector({}),
      useSessionAccess: vi.fn(),
      usePanelInfo: vi.fn(),
      useWorkspaces: <S,>(selector: (state: object) => S): S => selector({
        archivedSessionIds: [], pinnedSessionIds: [], items: [],
      }),
      useSecureDirs: <S,>(selector: (state: object) => S): S => selector({
        roots: [], isolationRoots: [], status: 'ready',
      }),
      useDirectoryFlow: <S,>(selector: (occupied: boolean) => S): S => selector(true),
      useStore: <S,>(selector: (state: object) => S): S => selector(view),
      actions: { setListView: vi.fn(), setGroupExpanded: vi.fn(), setSessionOrder: vi.fn() },
      open: vi.fn(),
      unarchiveSession: vi.fn(),
      requestSessionRename: vi.fn(),
      notifyArchivedNotOpenable: vi.fn(),
      searchSessions: vi.fn(),
      searchResultLimit: 20,
      registerSecureDir,
      removeSecureDir: vi.fn(),
      reorderSecureDir: vi.fn(),
      setDirectoryBusy: vi.fn(),
      startSession: vi.fn(),
      t: (key: string) => key,
    } as SecureZoneProps

    render(<SecureZone {...props} />)
    const add = screen.getByRole('button', { name: 'zone.secure.add' })
    fireEvent.click(add)
    await waitFor(() => { expect(directoryOwner?.open).toBe(true) })
    expect(openRequests).toBe(1)

    await act(async () => { directoryOwner?.onPicked('C:/secure/added') })
    expect(registerSecureDir).toHaveBeenCalledWith('C:/secure/added')
    await waitFor(() => { expect(directoryOwner?.open).toBe(false) })

    fireEvent.click(add)
    await waitFor(() => { expect(directoryOwner?.open).toBe(true) })
    expect(openRequests).toBe(2)
  })
})
