import { describe, expect, it } from 'vitest'
import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { omitSecureWorkspaces } from '../src/client/workspace-isolation.ts'

/** Build one Workspace row whose path is the behavior under test. */
function workspace(path: string): WorkspaceView {
  return {
    workspaceId: path as WorkspaceView['workspaceId'],
    path,
    title: path,
    sessionIds: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('omitSecureWorkspaces', () => {
  it('omits the zone root, registered folders, and their children', () => {
    const rows = [
      workspace('C:/work/ordinary'),
      workspace('C:/users/test/.dsh/zones/secure'),
      workspace('C:/secure/projects/alpha/src'),
      workspace('C:/secure/projects/alpha'),
    ]

    expect(omitSecureWorkspaces(rows, [
      'C:/users/test/.dsh/zones/secure',
      'C:/secure/projects/alpha',
    ])).toEqual([rows[0]])
  })

  it('keeps siblings that merely share a path prefix', () => {
    const ordinary = workspace('C:/secure/projects/alpha-copy')
    expect(omitSecureWorkspaces(
      [ordinary, workspace('C:/secure/projects/alpha')],
      ['C:/secure/projects/alpha'],
    )).toEqual([ordinary])
  })

  it('normalizes Windows separators and drive-letter casing', () => {
    const ordinary = workspace('C:/work/ordinary')
    expect(omitSecureWorkspaces(
      [workspace('c:\\secure\\projects\\alpha\\src'), ordinary],
      ['C:/secure/projects/alpha'],
    )).toEqual([ordinary])
  })
})
