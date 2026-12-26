/**
 * EffortSlider: the composer model seat's reasoning-level pane.
 * A Codex-style dial: a 26px rail, one notch per offered level, and a 30px knob
 * whose fill stops at the knob's centre. Ordinary levels fill solid; the top
 * level runs the blue → violet ramp, drops the notches, and turns the title
 * violet, so the highest level reads as a different kind of stop rather than one
 * more step. A pointer drag previews locally before committing on release, so
 * crossing levels sends one selection. Keyboard users get the WAI-ARIA slider
 * pattern (arrows step, Home/End jump) on the pane's single focus stop. A
 * session that has not chosen one of the offered levels rests with a hollow knob
 * at the rail's start.
 */
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import clsx from 'clsx'
import css from './EffortSlider.module.css'

/** One discrete reasoning level on the slider. */
export interface EffortSliderLevel {
  /** Stable identity of the stop. */
  key: string
  /** Effort submitted when chosen. */
  effort: string
  /** Localized level name shown while it is in use. */
  label: string
}

/** Knob diameter; the rail insets and the notch stroke share it. */
const KNOB = 30

/**
 * Map a pointer x coordinate onto a stop, using the same knob inset as the rail.
 * @param track - the measured rail element.
 * @param clientX - viewport x coordinate.
 * @param count - number of stops; at least one.
 * @returns the nearest stop index, clamped to the rail.
 */
function indexAtX(track: HTMLElement, clientX: number, count: number): number {
  const rect = track.getBoundingClientRect()
  if (rect.width === 0) return 0
  const travel = rect.width - KNOB
  return Math.min(Math.max(Math.round((clientX - rect.left - KNOB / 2) / travel * (count - 1)), 0), count - 1)
}

/**
 * Render the reasoning-level slider.
 * @param props.levels - stops in escalation order; at least two.
 * @param props.value - effort in use; one the stops do not offer leaves the slider at rest.
 * @param props.onChange - called with the chosen effort, never the current one.
 * @param props.label - localized accessible name of the slider.
 * @param props.restLabel - localized caption shown while no offered level is in use.
 * @param props.modelName - model the stops belong to, captioned under the title; omitted when unknown.
 * @param props.disabled - lock the control, typically while a selection is in flight.
 * @param props.className - extra class for layout placement.
 * @returns the slider element.
 */
export function EffortSlider({
  levels, value, onChange, label, restLabel, modelName, disabled = false, className,
}: {
  levels: readonly EffortSliderLevel[]
  value: string | undefined
  onChange: (effort: string) => void
  label: string
  restLabel: string
  // `| undefined` so a caller can forward an optional name straight through
  // under exactOptionalPropertyTypes.
  modelName?: string | undefined
  disabled?: boolean
  // `| undefined` so a caller can forward an optional class straight through
  // under exactOptionalPropertyTypes (a CSS-module lookup is string|undefined).
  className?: string | undefined
}) {
  const count = levels.length
  const trackRef = useRef<HTMLDivElement | null>(null)
  const dragging = useRef(false)
  const [draft, setDraft] = useState<number | null>(null)
  const selected = levels.findIndex(level => level.effort === value)
  const active = draft ?? selected
  const atRest = active < 0
  // The knob centre travels between the rail's rounded ends, so a stop sits at
  // `index / (count - 1)` of that travel.
  const position = count <= 1 ? 0 : Math.min(Math.max(active / (count - 1), 0), 1)
  const level = atRest ? 'rest' : active === count - 1 ? 'top' : 'level'

  const step = (offset: number): void => {
    // From rest the first rightward step takes the first level; leftward stays.
    if (atRest) {
      const first = levels[0]
      if (offset > 0 && first !== undefined) onChange(first.effort)
      return
    }
    const next = Math.min(Math.max(active + offset, 0), count - 1)
    const level = levels[next]
    if (next !== selected && level !== undefined) onChange(level.effort)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return
    const offset = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1
        : null
    if (offset !== null) {
      event.preventDefault()
      event.stopPropagation()
      step(offset)
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      event.stopPropagation()
      const next = event.key === 'Home' ? 0 : count - 1
      const level = levels[next]
      if (next !== selected && level !== undefined) onChange(level.effort)
    }
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (disabled || event.button !== 0) return
    const track = trackRef.current
    if (track === null) return
    dragging.current = true
    event.currentTarget.focus()
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    setDraft(indexAtX(track, event.clientX, count))
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!dragging.current || disabled) return
    const track = trackRef.current
    if (track === null) return
    setDraft(indexAtX(track, event.clientX, count))
  }

  /**
   * End a pointer gesture.
   * @param event - the terminating pointer event.
   * @param commit - whether to submit the stop under the pointer; a cancel only discards the preview.
   */
  const endDrag = (event: PointerEvent<HTMLDivElement>, commit: boolean): void => {
    if (!dragging.current) return
    dragging.current = false
    const track = trackRef.current
    const next = track === null ? 0 : indexAtX(track, event.clientX, count)
    setDraft(null)
    const level = levels[next]
    if (commit && next !== selected && level !== undefined) onChange(level.effort)
  }

  return (
    <div
      className={clsx(css.slider, disabled && css.sliderDisabled, className)}
      data-level={level}
      style={{ '--dsh-effort-pos': String(atRest ? 0 : position) } as CSSProperties}
    >
      <div className={css.header}>
        <span className={css.title}>{atRest ? restLabel : levels[active]?.label}</span>
        {modelName === undefined ? null : <span className={css.model}>{modelName}</span>}
      </div>
      <div
        ref={trackRef}
        role="slider"
        aria-label={label}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={count - 1}
        aria-valuenow={atRest ? 0 : active}
        aria-valuetext={atRest ? restLabel : levels[active]?.label}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : 0}
        data-dragging={draft !== null ? 'true' : undefined}
        className={css.control}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => { endDrag(event, true) }}
        onPointerCancel={(event) => { endDrag(event, false) }}
      >
        <div className={css.track}>
          <div className={clsx(css.fill, atRest && css.fillRest)} />
          {levels.map((stop, index) => (
            <span
              key={stop.key}
              className={clsx(css.dot, !atRest && index <= active && css.dotPassed)}
              style={{ '--dsh-effort-tick': String(count <= 1 ? 0 : index / (count - 1)) } as CSSProperties}
            />
          ))}
        </div>
        <span className={clsx(css.knob, atRest && css.knobRest)} />
      </div>
    </div>
  )
}
