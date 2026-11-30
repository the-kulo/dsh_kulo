import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { SecureDirectoryRegistry } from '../src/client/secure-dirs.ts'

describe('SecureDirectoryRegistry', () => {
  it('publishes registered folders and the complete isolation roots', async () => {
    const listSecureDirs = vi.fn().mockResolvedValue({
      ok: true,
      value: {
        roots: ['C:/secure/added'],
        isolationRoots: ['C:/users/test/.dsh/zones/secure', 'C:/secure/added'],
      },
    })
    const ctx = Object.assign({} as Context, { remote: { session: { listSecureDirs } } })
    const registry = new SecureDirectoryRegistry(ctx)

    await expect(registry.load()).resolves.toEqual(['C:/secure/added'])
    expect(registry.store.getSnapshot()).toEqual({
      roots: ['C:/secure/added'],
      isolationRoots: ['C:/users/test/.dsh/zones/secure', 'C:/secure/added'],
      status: 'ready',
    })
    expect(registry.isolates('C:/users/test/.dsh/zones/secure')).toBe(true)
    expect(registry.isolates('C:/secure/added/child')).toBe(true)
    expect(registry.isolates('C:/ordinary')).toBe(false)
  })

  it('keeps registered-folder isolation when an older Host omits the new field', async () => {
    const listSecureDirs = vi.fn().mockResolvedValue({
      ok: true,
      value: { roots: ['C:/secure/added'] },
    })
    const registry = new SecureDirectoryRegistry(Object.assign({} as Context, { remote: { session: { listSecureDirs } } }))

    await registry.load()
    expect(registry.store.getSnapshot().isolationRoots).toEqual(['C:/secure/added'])
    expect(registry.isolates('C:/secure/added/child')).toBe(true)
  })
})
