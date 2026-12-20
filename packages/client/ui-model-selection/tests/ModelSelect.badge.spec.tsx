// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ModelDirectoryState } from '../src/client/directory.ts'
import { ModelSelect } from '../src/client/ModelSelect.tsx'

/** The seat's derived prop type, so the fixture states every share it renders. */
type SeatProps = ComponentProps<typeof ModelSelect>

/** The locale seat's key echo, so accessible names stay deterministic. */
const t = (key: string): string => key

const badgedModel: ModelDirectoryState = {
  current: { provider: 'deepseek', model: 'deepseek-flash', reasoningEffort: 'high' },
  routable: true,
  groups: [{
    id: 'deepseek',
    name: 'DeepSeek',
    models: [{
      id: 'deepseek-flash',
      name: 'DeepSeek-V4.1-Flash',
      badge: { text: { en: '1214', zh: '1214' }, tone: 'info' },
      reasoning: {
        efforts: [{ id: 'high', name: 'High' }],
        defaultEffort: 'high',
      },
    }],
  }],
  failures: [],
  status: 'ready',
  pending: null,
  error: null,
}

type BadgeText = string | { en: string; [locale: string]: string }

function renderSeat(state: ModelDirectoryState, resolveText: (text: BadgeText) => string): void {
  const props = {
    available: true,
    directory: createSnapshotStore<ModelDirectoryState>(state),
    load: vi.fn(),
    resolveText,
    select: vi.fn(async () => ({ ok: true as const, value: undefined })),
    locked: false,
    t,
    renderSlot: vi.fn((_name: unknown, _owner: unknown, options?: { fallback?: unknown }) => options?.fallback ?? null),
  } as SeatProps
  render(<ModelSelect {...props} />)
}

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

afterEach(() => { cleanup() })

describe('ModelSelect listed badges', () => {
  it('places the badge before the name in the trigger and after it in the model menu', () => {
    renderSeat(badgedModel, text => typeof text === 'string' ? text : text.en)

    const trigger = screen.getByRole('button', { name: 'trigger.ariaEffort' })
    const triggerText = trigger.textContent ?? ''
    expect(triggerText.indexOf('1214')).toBeLessThan(triggerText.indexOf('DeepSeek-V4.1-Flash'))

    fireEvent.click(trigger)
    const modelRow = screen.getByRole('menuitem', { name: /menu\.model/ })
    expect(modelRow.textContent).toMatch(/menu\.model\s*DeepSeek-V4\.1-Flash\s+1214/)

    fireEvent.click(modelRow)
    const option = screen.getByRole('menuitemradio', { name: /DeepSeek-V4\.1-Flash/ })
    expect(option.textContent).toMatch(/DeepSeek-V4\.1-Flash\s+1214/)
    expect(option.querySelector('[data-tone="info"]')?.textContent).toBe('1214')
  })

  it('resolves the provider text for the active locale', () => {
    renderSeat(
      {
        ...badgedModel,
        groups: [{
          ...badgedModel.groups[0]!,
          models: [{
            ...badgedModel.groups[0]!.models[0]!,
            badge: { text: { en: 'Latest', zh: '最新' }, tone: 'neutral' },
          }],
        }],
      },
      text => typeof text === 'string' ? text : text.zh ?? text.en,
    )

    const trigger = screen.getByRole('button', { name: 'trigger.ariaEffort' })
    expect(trigger.textContent).toContain('最新')
    expect(trigger.querySelector('[data-tone="neutral"]')?.textContent).toBe('最新')
  })
})
