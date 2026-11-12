/** The live set of directories a secure-zone Session may access. */
import type { Context } from '@deepseek-ai/cordis'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'

/** Observable lifecycle of the secure-zone directory list. */
export interface SecureDirsState {
  /** Additional secure-zone roots in registration order. */
  roots: readonly string[]
  status: 'idle' | 'loading' | 'ready' | 'error'
}

/** Loads and refreshes the secure-zone directory list from the running Host. */
export class SecureDirectoryDirectory {
  /** Current list value and load lifecycle. */
  readonly store: SnapshotStore<SecureDirsState> = createSnapshotStore({
    roots: [],
    status: 'idle',
  })

  private inflight: Promise<readonly string[]> | undefined

  /**
   * @param ctx - the plugin context whose `remote.session` namespace answers.
   */
  constructor(private readonly ctx: Context) {}

  /**
   * Read the current list, sharing one in-flight load. A forced read skips the
   * ready-value short-circuit so a mutation reloads the Host's set.
   * @param force - reload even while a ready value is displayed.
   * @returns the additional secure-zone roots.
   */
  load(force = false): Promise<readonly string[]> {
    const state = this.store.getSnapshot()
    if (state.status === 'ready' && !force) return Promise.resolve(state.roots)
    if (this.inflight !== undefined && !force) return this.inflight
    // A forced refresh keeps the current value on screen; only a first load
    // claims the loading state.
    if (state.status !== 'ready') {
      this.store.update((draft) => { draft.status = 'loading' })
    }
    const operation = this.ctx.remote.session.listSecureDirs().then((response) => {
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`)
      const roots = response.value.roots
      this.store.set({ roots, status: 'ready' })
      return roots
    }).catch((error: unknown) => {
      console.warn('secure-zone directory list failed to load:', error)
      this.store.update((draft) => { draft.status = 'error' })
      throw error
    }).finally(() => {
      if (this.inflight === operation) this.inflight = undefined
    })
    this.inflight = operation
    return operation
  }

  /** Reload after the Host's directory set changed. */
  refresh(): void {
    this.inflight = undefined
    void this.load(true).catch(() => { /* the browser surfaces the shared error */ })
  }

  /**
   * Withdraw one directory and reload the list.
   * @param path - absolute or tilde-prefixed directory to remove.
   */
  async remove(path: string): Promise<void> {
    const response = await this.ctx.remote.session.removeSecureDir({ path })
    if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`)
    this.refresh()
  }
}
