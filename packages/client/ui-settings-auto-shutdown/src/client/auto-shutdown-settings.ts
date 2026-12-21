/** Ordered writes and notices for the auto-shutdown settings card. */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'

/** The served auto-shutdown namespace's accepted fields. */
export interface AutoShutdownSettings {
  /** Arm the watcher on load. */
  armed?: boolean
  /** Stable whole-host idle window in milliseconds. */
  idleMs?: number
  /** System shutdown countdown in seconds. */
  graceSeconds?: number
  /** Log instead of executing the shutdown command. */
  dryRun?: boolean
}

/** Mutation state shared by the card and the shell notice. */
export interface AutoShutdownMutation {
  busy: boolean
  notice: 'saved' | 'failed' | null
  sequence: number
}

/**
 * Writes one Host setting immediately per interaction. The settings transport
 * orders queued writes and fences their revisions, so rapid commits keep order;
 * only the latest settlement publishes the outcome notice.
 */
export class AutoShutdownSettingsController {
  /** Observable mutation outcome. */
  readonly state = createSnapshotStore<AutoShutdownMutation>({ busy: false, notice: null, sequence: 0 })

  private generation = 0

  /** @param form - Host-owned configuration form for the auto-shutdown entry. */
  constructor(private readonly form: ConfigForm<AutoShutdownSettings>) {}

  /**
   * Persist the armed switch.
   * @param armed - requested watch state.
   * @returns completion after the write settles.
   */
  async setArmed(armed: boolean): Promise<void> {
    await this.write('armed', armed)
  }

  /**
   * Persist the idle window in minutes.
   * @param minutes - whole minutes between 1 and the Host field bound.
   * @returns completion after the write settles.
   */
  async setIdleMinutes(minutes: number): Promise<void> {
    await this.write('idleMs', Math.round(minutes * 60_000))
  }

  /**
   * Persist the shutdown countdown in seconds.
   * @param seconds - whole seconds no greater than the Host field bound.
   * @returns completion after the write settles.
   */
  async setGraceSeconds(seconds: number): Promise<void> {
    await this.write('graceSeconds', Math.round(seconds))
  }

  /**
   * Persist the dry-run switch.
   * @param dryRun - requested dry-run state.
   * @returns completion after the write settles.
   */
  async setDryRun(dryRun: boolean): Promise<void> {
    await this.write('dryRun', dryRun)
  }

  /** Clear the displayed mutation notice. */
  dismiss(): void {
    this.state.update(state => { state.notice = null })
  }

  /**
   * Queue one field write and publish its outcome unless a newer write ran.
   * @param field - scalar field inside the namespace section.
   * @param value - JSON-shaped value selected by the user.
   * @returns completion after this write settles.
 */
  private async write(field: string, value: unknown): Promise<void> {
    const generation = ++this.generation
    this.state.update(state => { state.busy = true; state.notice = null })
    let accepted = false
    try {
      accepted = await this.form.set(field, value)
    } catch (_error) {
      // Transport failures surface as a failed notice; the Host keeps its last accepted value.
    }
    if (generation !== this.generation) return
    this.state.update(state => {
      state.busy = false
      state.notice = accepted ? 'saved' : 'failed'
      state.sequence++
    })
  }
}
