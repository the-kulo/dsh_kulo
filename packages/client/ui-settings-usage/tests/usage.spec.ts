/** Hourly usage aggregation: Shanghai hours, total input, and the wire summary. */

import { describe, expect, it } from 'vitest'
import { shanghaiHour, summarizeUsage, totalInputTokens } from '../src/usage.ts'
import type { UsageBucketSummary } from '../src/types.ts'

function bucket(
  date: string,
  hour: number,
  provider: string,
  model: string,
  totals: Partial<UsageBucketSummary> = {},
): UsageBucketSummary {
  return {
    date, hour, provider, model,
    inputTokens: 0, cachedTokens: 0, outputTokens: 0, totalTokens: 0, requests: 0,
    ...totals,
  }
}

describe('shanghaiHour', () => {
  it('reads the fixed UTC+8 clock hour', () => {
    expect(shanghaiHour(Date.parse('2026-11-10T00:00:00+08:00'))).toBe(0)
    expect(shanghaiHour(Date.parse('2026-11-10T15:30:00+08:00'))).toBe(15)
    expect(shanghaiHour(Date.parse('2026-11-10T23:59:00+08:00'))).toBe(23)
  })

  it('rolls a UTC afternoon into the next Shanghai day', () => {
    expect(shanghaiHour(Date.parse('2026-11-10T16:00:00Z'))).toBe(0)
  })
})

describe('totalInputTokens', () => {
  it('adds cached reads and writes to the uncached input', () => {
    expect(totalInputTokens({
      inputTokens: 10, cachedTokens: 5, outputTokens: 2, totalTokens: 17, requests: 1,
    })).toBe(15)
  })
})

describe('summarizeUsage', () => {
  it('sums hourly buckets into day, provider, and model totals with an hourly breakdown', () => {
    const summary = summarizeUsage([
      bucket('2026-11-10', 9, 'lakala', 'm', { inputTokens: 10, cachedTokens: 1, outputTokens: 2, totalTokens: 13, requests: 1 }),
      bucket('2026-11-10', 10, 'lakala', 'm', { inputTokens: 20, cachedTokens: 2, outputTokens: 3, totalTokens: 25, requests: 1 }),
      bucket('2026-11-10', 9, 'lakala', 'm2', { inputTokens: 1, cachedTokens: 0, outputTokens: 1, totalTokens: 2, requests: 1 }),
    ])
    expect(summary.days).toHaveLength(1)
    const day = summary.days[0]!
    expect(day.date).toBe('2026-11-10')
    expect(day.inputTokens).toBe(31)
    expect(day.cachedTokens).toBe(3)
    expect(day.outputTokens).toBe(6)
    expect(day.requests).toBe(3)
    const lakala = day.providers.find(provider => provider.id === 'lakala')
    expect(lakala?.inputTokens).toBe(31)
    const model = lakala?.models.find(entry => entry.model === 'm')
    expect(model?.inputTokens).toBe(30)
    expect(model?.hours?.map(hour => hour.hour)).toEqual([9, 10])
    expect(model?.hours?.[0]?.inputTokens).toBe(10)
    expect(model?.hours?.[1]?.inputTokens).toBe(20)
  })

  it('filters rows outside the inclusive day range', () => {
    const summary = summarizeUsage([
      bucket('2026-11-09', 23, 'lakala', 'm'),
      bucket('2026-11-10', 0, 'lakala', 'm'),
      bucket('2026-11-11', 0, 'lakala', 'm'),
    ], '2026-11-10', '2026-11-10')
    expect(summary.days.map(day => day.date)).toEqual(['2026-11-10'])
  })

  it('sorts hours ascending within a model', () => {
    const summary = summarizeUsage([
      bucket('2026-11-10', 14, 'lakala', 'm'),
      bucket('2026-11-10', 9, 'lakala', 'm'),
    ])
    const model = summary.days[0]?.providers[0]?.models[0]
    expect(model?.hours?.map(hour => hour.hour)).toEqual([9, 14])
  })
})
