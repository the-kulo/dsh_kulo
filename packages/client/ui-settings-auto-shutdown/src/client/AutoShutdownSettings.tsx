/** General settings card and shell notice for automatic shutdown. */
import { useState } from 'react'
import { Switch, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './AutoShutdownSettings.module.css'
import type { AutoShutdownMutation, AutoShutdownSettings } from './auto-shutdown-settings.ts'

/** Default idle window shown before the Host resolves its section. */
const DEFAULT_IDLE_MINUTES = 5
/** Default countdown shown before the Host resolves its section. */
const DEFAULT_GRACE_SECONDS = 60
/** Mirrors the Host field bound so a value is never committed out of range. */
const MIN_IDLE_MINUTES = 1
/** Mirrors the Host field bound (2^31-1 ms) in whole minutes. */
const MAX_IDLE_MINUTES = 35_791
/** Mirrors the Host field bound (2^31-1 ms) in whole seconds. */
const MAX_GRACE_SECONDS = 2_147_483

/** Accepted settings and write callbacks supplied by the plugin. */
export interface AutoShutdownInjected {
  hooks: {
    form: ObservableSnapshot<ConfigFormSnapshot<AutoShutdownSettings>>
    mutation: ObservableSnapshot<AutoShutdownMutation>
  }
  setArmed(armed: boolean): Promise<void>
  setIdleMinutes(minutes: number): Promise<void>
  setGraceSeconds(seconds: number): Promise<void>
  setDryRun(dryRun: boolean): Promise<void>
  dismiss(): void
}

type Face = InjectFace<AutoShutdownInjected> & PropsLocale<'settings.autoShutdown'>

/** Clamp one numeric field to its bounds. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Whole minutes of a millisecond idle window, defaulted before the Host resolves. */
function idleMinutesOf(idleMs: number | undefined): number {
  if (idleMs === undefined || !Number.isFinite(idleMs)) return DEFAULT_IDLE_MINUTES
  return clamp(Math.round(idleMs / 60_000), MIN_IDLE_MINUTES, MAX_IDLE_MINUTES)
}

/** Whole seconds of a countdown, defaulted before the Host resolves. */
function graceSecondsOf(graceSeconds: number | undefined): number {
  if (graceSeconds === undefined || !Number.isFinite(graceSeconds)) return DEFAULT_GRACE_SECONDS
  return clamp(Math.round(graceSeconds), 0, MAX_GRACE_SECONDS)
}

/** One labeled row whose right cell is a directly editable whole-number field. */
function NumberField({ id, label, description, value, unit, min, max, disabled, onChange }: {
  /** Input id for this field. */
  id: string
  /** Row title, also the input's accessible name. */
  label: string
  /** Row explanation. */
  description: string
  /** Persisted whole-number value; the field shows it until editing starts. */
  value: number
  /** Localized unit shown after the input. */
  unit: string
  /** Lower bound accepted on commit. */
  min: number
  /** Upper bound accepted on commit. */
  max: number
  /** Whether writes are refused while the panel is busy or read-only. */
  disabled: boolean
  /** Write the committed value immediately. */
  onChange: (next: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    if (draft === null) return
    const parsed = Number(draft)
    setDraft(null)
    if (draft.trim() === '' || !Number.isFinite(parsed)) return
    const next = clamp(Math.round(parsed), min, max)
    if (next !== value) onChange(next)
  }
  return (
    <div className={css.row}>
      <div className={css.rowText}>
        <div className={css.title}>{label}</div>
        <div className={css.desc}>{description}</div>
      </div>
      <div className={css.control}>
        <input
          className={css.input}
          id={id}
          type="number"
          inputMode="numeric"
          step={1}
          min={min}
          max={max}
          aria-label={label}
          value={draft ?? String(value)}
          disabled={disabled}
          onChange={event => { setDraft(event.target.value) }}
          onBlur={commit}
          onKeyDown={event => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            commit()
          }}
        />
        <span className={css.unit}>{unit}</span>
      </div>
    </div>
  )
}

/**
 * Render the auto-shutdown preference group.
 * @param props - settings hooks, writers and localized copy.
 * @returns the four preference rows.
 */
export function AutoShutdownSettings({ useForm, useMutation, setArmed, setIdleMinutes, setGraceSeconds, setDryRun, t }: PropsRuntime<'settings.general.item'> & Face) {
  const form = useForm(value => value)
  const busy = useMutation(value => value.busy)
  const disabled = busy || form.status !== 'ready' || !form.writable
  return (
    <div className={css.group}>
      <div className={css.row}>
        <div className={css.rowText}>
          <div className={css.title}>{t('title')}</div>
          <div className={css.desc}>{t('description')}</div>
        </div>
        <Switch
          checked={form.value?.armed === true}
          label={t('armed')}
          disabled={disabled}
          onChange={armed => { void setArmed(armed) }}
        />
      </div>
      <NumberField
        id="auto-shutdown-idle-minutes"
        label={t('idleMinutes')}
        description={t('idleMinutesDescription')}
        value={idleMinutesOf(form.value?.idleMs)}
        unit={t('minutesUnit')}
        min={MIN_IDLE_MINUTES}
        max={MAX_IDLE_MINUTES}
        disabled={disabled}
        onChange={minutes => { void setIdleMinutes(minutes) }}
      />
      <NumberField
        id="auto-shutdown-grace-seconds"
        label={t('graceSeconds')}
        description={t('graceSecondsDescription')}
        value={graceSecondsOf(form.value?.graceSeconds)}
        unit={t('secondsUnit')}
        min={0}
        max={MAX_GRACE_SECONDS}
        disabled={disabled}
        onChange={seconds => { void setGraceSeconds(seconds) }}
      />
      <div className={css.row}>
        <div className={css.rowText}>
          <div className={css.title}>{t('dryRun')}</div>
          <div className={css.desc}>{t('dryRunDescription')}</div>
        </div>
        <Switch
          checked={form.value?.dryRun !== false}
          label={t('dryRun')}
          disabled={disabled}
          onChange={dryRun => { void setDryRun(dryRun) }}
        />
      </div>
    </div>
  )
}

/**
 * Keep the save outcome visible after settings closes.
 * @param props - mutation hook, dismissal and localized copy.
 * @returns the current toast, or nothing.
 */
export function AutoShutdownToast({ useMutation, dismiss, t }: PropsRuntime<'shell.overlay'> & Face) {
  const state = useMutation(value => value)
  if (state.notice === null) return null
  return <Toast key={state.sequence} text={t(state.notice)} onDone={dismiss}
    {...state.notice === 'saved' ? { tone: 'success' as const } : {}} />
}
