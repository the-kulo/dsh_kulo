// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ModelDirectoryState } from '../src/client/directory.ts'
import { ModelSelect } from '../src/client/ModelSelect.tsx'

/** The seat's derived prop type, so the fixture states every share it renders. */
type SeatProps = ComponentProps<typeof ModelSelect>

/** The locale seat's key echo, so accessible names stay deterministic. */
const t = (key: string): string => key

const fourLevels: ModelDirectoryState = {
  current: { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'high' },
  routable: true,
  groups: [{
    id: 'deepseek',
    name: 'DeepSeek',
    models: [{
      id: 'deepseek-chat',
      name: 'DeepSeek Chat',
      reasoning: {
        efforts: [
          { id: 'off', name: 'Off' },
          { id: 'low', name: 'Low' },
          { id: 'high', name: 'High' },
          { id: 'max', name: 'Max' },
        ],
        defaultEffort: 'high',
      },
    }],
  }],
  failures: [],
  status: 'ready',
  pending: null,
  error: null,
}

function renderSeat(state: ModelDirectoryState): ReturnType<typeof vi.fn> {
  const select = vi.fn(async () => ({ ok: true as const, value: undefined }))
  const props = {
    available: true,
    directory: createSnapshotStore<ModelDirectoryState>(state),
    load: vi.fn(),
    resolveText: (text: string | { en: string }) => typeof text === 'string' ? text : text.en,
    select,
    locked: false,
    t,
    renderSlot: vi.fn(() => null),
  } as SeatProps
  render(<ModelSelect {...props} />)
  return select
}

afterEach(() => { cleanup() })

describe('ModelSelect effort pane', () => {
  it('replaces the effort rows with a slider that submits the chosen level', () => {
    const select = renderSeat(fourLevels)
    fireEvent.click(screen.getByRole('button', { name: 'trigger.ariaEffort' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /menu\.effort/ }))
    const slider = screen.getByRole('slider', { name: 'menu.effort' })
    expect(slider.getAttribute('aria-valuenow')).toBe('2')
    expect(screen.queryByRole('menuitemradio')).toBeNull()
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(select).toHaveBeenCalledWith({
      provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'max',
    })
  })

  it('rests the slider when the model declares no default and the session chose none', () => {
    renderSeat({
      ...fourLevels,
      current: { provider: 'deepseek', model: 'deepseek-chat' },
      groups: [{
        id: 'deepseek',
        name: 'DeepSeek',
        models: [{
          id: 'deepseek-chat',
          name: 'DeepSeek Chat',
          reasoning: {
            efforts: [
              { id: 'minimal', name: 'Minimal' },
              { id: 'low', name: 'Low' },
              { id: 'medium', name: 'Medium' },
              { id: 'high', name: 'High' },
            ],
          },
        }],
      }],
    })
    fireEvent.click(screen.getByRole('button', { name: 'trigger.ariaEffort' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /menu\.effort/ }))
    const slider = screen.getByRole('slider', { name: 'menu.effort' })
    expect(slider.getAttribute('aria-valuemax')).toBe('3')
    expect(slider.getAttribute('aria-valuetext')).toBe('effort.providerDefault')
  })

  it('keeps a checkable row when the model offers a single level', () => {
    renderSeat({
      ...fourLevels,
      current: { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'off' },
      groups: [{
        id: 'deepseek',
        name: 'DeepSeek',
        models: [{
          id: 'deepseek-chat',
          name: 'DeepSeek Chat',
          reasoning: { efforts: [{ id: 'off', name: 'Off' }], defaultEffort: 'off' },
        }],
      }],
    })
    fireEvent.click(screen.getByRole('button', { name: 'trigger.ariaEffort' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /menu\.effort/ }))
    const row = screen.getByRole('menuitemradio', { name: /Off/ })
    expect(row.getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByRole('slider')).toBeNull()
  })
})
