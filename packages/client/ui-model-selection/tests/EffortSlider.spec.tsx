// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { EffortSlider, type EffortSliderLevel } from '../src/client/EffortSlider.tsx'

const levels: EffortSliderLevel[] = [
  { key: 'off', effort: 'off', label: 'Off' },
  { key: 'low', effort: 'low', label: 'Low' },
  { key: 'high', effort: 'high', label: 'High' },
  { key: 'max', effort: 'max', label: 'Max' },
]

/** Controlled seat so a committed change re-renders the value in use. */
function Harness({ initial }: { initial: string | undefined }) {
  const [value, setValue] = useState<string | undefined>(initial)
  return (
    <EffortSlider
      levels={levels}
      value={value}
      onChange={setValue}
      label="Effort"
      restLabel="Default"
    />
  )
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, right: 200, bottom: 20, width: 200, height: 20, x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('EffortSlider', () => {
  it('announces the selected level through the slider pattern', () => {
    render(<EffortSlider levels={levels} value="low" onChange={vi.fn()} label="Effort" restLabel="Default" />)
    const slider = screen.getByRole('slider', { name: 'Effort' })
    expect(slider.getAttribute('aria-valuemin')).toBe('0')
    expect(slider.getAttribute('aria-valuemax')).toBe('3')
    expect(slider.getAttribute('aria-valuenow')).toBe('1')
    expect(slider.getAttribute('aria-valuetext')).toBe('Low')
    expect(slider.getAttribute('aria-disabled')).toBeNull()
  })

  it('names the level in use above the rail', () => {
    render(<EffortSlider levels={levels} value="high" onChange={vi.fn()} label="Effort" restLabel="Default" />)
    expect(screen.getByText('High')).not.toBeNull()
  })

  it('marks the top level apart from an ordinary one and from rest', () => {
    const { rerender } = render(
      <EffortSlider levels={levels} value="low" onChange={vi.fn()} label="Effort" restLabel="Default" />,
    )
    expect(screen.getByRole('slider', { name: 'Effort' }).closest('[data-level]')?.getAttribute('data-level'))
      .toBe('level')
    rerender(<EffortSlider levels={levels} value="max" onChange={vi.fn()} label="Effort" restLabel="Default" />)
    expect(screen.getByRole('slider', { name: 'Effort' }).closest('[data-level]')?.getAttribute('data-level'))
      .toBe('top')
    rerender(<EffortSlider levels={levels} value={undefined} onChange={vi.fn()} label="Effort" restLabel="Default" />)
    expect(screen.getByRole('slider', { name: 'Effort' }).closest('[data-level]')?.getAttribute('data-level'))
      .toBe('rest')
  })

  it('captions the model under the level title only when one is given', () => {
    const { rerender } = render(
      <EffortSlider levels={levels} value="low" onChange={vi.fn()} label="Effort" restLabel="Default" />,
    )
    expect(screen.queryByText('Acme Think')).toBeNull()
    rerender(
      <EffortSlider
        levels={levels}
        value="low"
        onChange={vi.fn()}
        label="Effort"
        restLabel="Default"
        modelName="Acme Think"
      />,
    )
    expect(screen.getByText('Acme Think')).not.toBeNull()
  })

  it('rests at the track start while the effort is not one of the stops', () => {
    render(<Harness initial={undefined} />)
    const slider = screen.getByRole('slider', { name: 'Effort' })
    expect(slider.getAttribute('aria-valuetext')).toBe('Default')
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(slider.getAttribute('aria-valuetext')).toBe('Default')
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(slider.getAttribute('aria-valuetext')).toBe('Off')
  })

  it('steps one level per arrow key and jumps with Home and End', () => {
    render(<Harness initial="low" />)
    const slider = screen.getByRole('slider', { name: 'Effort' })
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(slider.getAttribute('aria-valuenow')).toBe('2')
    fireEvent.keyDown(slider, { key: 'ArrowUp' })
    expect(slider.getAttribute('aria-valuenow')).toBe('3')
    fireEvent.keyDown(slider, { key: 'End' })
    expect(slider.getAttribute('aria-valuenow')).toBe('3')
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(slider.getAttribute('aria-valuenow')).toBe('2')
    fireEvent.keyDown(slider, { key: 'Home' })
    expect(slider.getAttribute('aria-valuenow')).toBe('0')
  })

  it('clamps at the ends without reporting the value already selected', () => {
    const onChange = vi.fn()
    render(<EffortSlider levels={levels} value="off" onChange={onChange} label="Effort" restLabel="Default" />)
    const slider = screen.getByRole('slider', { name: 'Effort' })
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    fireEvent.keyDown(slider, { key: 'Home' })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('previews a pointer drag locally and commits it on release', () => {
    const onChange = vi.fn()
    render(<EffortSlider levels={levels} value="low" onChange={onChange} label="Effort" restLabel="Default" />)
    const slider = screen.getByRole('slider', { name: 'Effort' })
    fireEvent.pointerDown(slider, { button: 0, clientX: 100 })
    expect(onChange).not.toHaveBeenCalled()
    expect(slider.getAttribute('aria-valuenow')).toBe('2')
    fireEvent.pointerMove(slider, { clientX: 190 })
    expect(slider.getAttribute('aria-valuenow')).toBe('3')
    fireEvent.pointerUp(slider, { clientX: 190 })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('max')
  })

  it('discards the preview when the pointer gesture is cancelled', () => {
    const onChange = vi.fn()
    render(<EffortSlider levels={levels} value="low" onChange={onChange} label="Effort" restLabel="Default" />)
    const slider = screen.getByRole('slider', { name: 'Effort' })
    fireEvent.pointerDown(slider, { button: 0, clientX: 190 })
    expect(slider.getAttribute('aria-valuenow')).toBe('3')
    fireEvent.pointerCancel(slider)
    expect(slider.getAttribute('aria-valuenow')).toBe('1')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('locks the stop and ignores input while disabled', () => {
    const onChange = vi.fn()
    render(
      <EffortSlider levels={levels} value="low" onChange={onChange} label="Effort" restLabel="Default" disabled />,
    )
    const slider = screen.getByRole('slider', { name: 'Effort' })
    expect(slider.getAttribute('aria-disabled')).toBe('true')
    expect(slider.getAttribute('tabindex')).toBe('-1')
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    fireEvent.pointerDown(slider, { button: 0, clientX: 190 })
    fireEvent.pointerUp(slider, { clientX: 190 })
    expect(onChange).not.toHaveBeenCalled()
  })
})
