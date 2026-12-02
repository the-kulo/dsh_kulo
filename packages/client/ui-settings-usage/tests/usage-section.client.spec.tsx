// @vitest-environment jsdom
/** Usage section: applying a range or model filter narrows the loaded snapshot locally. */

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { UsageDaySummary, UsageSummary } from '../src/types.ts'
import { shanghaiDay } from '../src/usage.ts'
import { shiftDay } from '../src/client/usageAggregate.ts'
import { UsageSection, type UsageSectionProps } from '../src/client/UsageSection.tsx'
import type {} from '../src/client/index.ts'
import { en, type UsageLocaleKey } from '../src/client/locales.ts'

const t: TranslateNS<'settings.usage'> = (key, params) => {
  const template = key in en ? en[key as UsageLocaleKey] : key
  return template.replace(/\{(\w+)\}/g, (match, name) => String(params?.[name] ?? match))
}

// jsdom has no layout engine, so the charts' container measurement needs a stub.
globalThis.ResizeObserver = class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
} as typeof ResizeObserver

function day(date: string, outputTokens: number, requests: number): UsageDaySummary {
  return {
    date, inputTokens: 1, cachedTokens: 0, outputTokens, totalTokens: outputTokens + 1, requests,
    providers: [{
      id: 'other', inputTokens: 1, cachedTokens: 0, outputTokens, totalTokens: outputTokens + 1, requests,
      models: [{
        provider: 'p', model: 'm', inputTokens: 1, cachedTokens: 0, outputTokens,
        totalTokens: outputTokens + 1, requests,
      }],
    }],
  }
}

function snapshot(): UsageSummary {
  const today = shanghaiDay(Date.now())
  return {
    timeZone: 'Asia/Shanghai',
    days: [day(shiftDay(today, -3), 200, 2), day(shiftDay(today, -20), 100, 1)],
    incomplete: false,
  }
}

function renderSection() {
  const summary = vi.fn(async () => snapshot())
  // UsageSectionProps also carries the slot runtime the Settings renderer supplies; this spec drives the section directly.
  render(<UsageSection {...({ summary, t } as UsageSectionProps)} />)
  return { summary }
}

/** The output-token KPI value, so chart axis labels cannot satisfy the matcher. */
async function outputValue(): Promise<string> {
  const label = await screen.findByText(en.kpiOutputTokens)
  const card = label.closest('article')
  if (card === null) throw new Error('output KPI card missing')
  return within(card).getByText(/^\d+$/).textContent ?? ''
}

afterEach(cleanup)

describe('UsageSection filters', () => {
  it('loads once, then applies 查询 without another Host call', async () => {
    const { summary } = renderSection()
    expect(await outputValue()).toBe('300')
    expect(summary).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: en.range7d }))
    fireEvent.click(screen.getByRole('button', { name: en.query }))

    expect(await outputValue()).toBe('200')
    expect(summary).toHaveBeenCalledTimes(1)
  })

  it('reloads when retry is pressed after a failure', async () => {
    const summary = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(snapshot())
    render(<UsageSection {...({ summary, t } as UsageSectionProps)} />)
    fireEvent.click(await screen.findByRole('button', { name: en.retry }))
    expect(await outputValue()).toBe('300')
    expect(summary).toHaveBeenCalledTimes(2)
  })
})
