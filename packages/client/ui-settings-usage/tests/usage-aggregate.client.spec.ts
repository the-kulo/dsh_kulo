/** Range-based granularity and hour/day/week period aggregation. */

import { describe, expect, it } from 'vitest'
import type {
  UsageDaySummary, UsageHourSummary, UsageModelSummary, UsageProviderSummary, UsageTotals,
} from '../src/types.ts'
import { aggregateByPeriod, granularityForRange } from '../src/client/usageAggregate.ts'

function totals(inputTokens: number): UsageTotals {
  return { inputTokens, cachedTokens: 0, outputTokens: 0, totalTokens: inputTokens, requests: 1 }
}

function hourSummary(hour: number, inputTokens: number): UsageHourSummary {
  return { hour, ...totals(inputTokens) }
}

function modelSummary(provider: string, model: string, hours: readonly UsageHourSummary[]): UsageModelSummary {
  return {
    provider, model,
    inputTokens: hours.reduce((sum, entry) => sum + entry.inputTokens, 0),
    cachedTokens: 0,
    outputTokens: 0,
    totalTokens: hours.reduce((sum, entry) => sum + entry.totalTokens, 0),
    requests: hours.length,
    hours,
  }
}

function providerSummary(models: readonly UsageModelSummary[]): UsageProviderSummary {
  return {
    id: 'other',
    inputTokens: models.reduce((sum, entry) => sum + entry.inputTokens, 0),
    cachedTokens: 0,
    outputTokens: 0,
    totalTokens: models.reduce((sum, entry) => sum + entry.totalTokens, 0),
    requests: models.reduce((sum, entry) => sum + entry.requests, 0),
    models,
  }
}

function daySummary(date: string, models: readonly UsageModelSummary[]): UsageDaySummary {
  const provider = providerSummary(models)
  return {
    date,
    inputTokens: provider.inputTokens,
    cachedTokens: provider.cachedTokens,
    outputTokens: provider.outputTokens,
    totalTokens: provider.totalTokens,
    requests: provider.requests,
    providers: [provider],
  }
}

describe('granularityForRange', () => {
  it('maps presets to hour, day, and week axes', () => {
    expect(granularityForRange('today')).toBe('hour')
    expect(granularityForRange('7d')).toBe('day')
    expect(granularityForRange('30d')).toBe('week')
    expect(granularityForRange('all')).toBe('week')
  })

  it('derives the custom granularity from the selected span', () => {
    expect(granularityForRange('custom', '2026-11-10', '2026-11-10')).toBe('hour')
    expect(granularityForRange('custom', '2026-11-04', '2026-11-10')).toBe('day')
    expect(granularityForRange('custom', '2026-10-12', '2026-11-10')).toBe('week')
  })
})

describe('aggregateByPeriod', () => {
  const days = [
    daySummary('2026-11-10', [
      modelSummary('lakala', 'm', [hourSummary(10, 5), hourSummary(9, 2)]),
      modelSummary('lakala', 'other', [hourSummary(9, 1)]),
    ]),
    daySummary('2026-11-11', [
      modelSummary('lakala', 'm', [hourSummary(9, 3)]),
    ]),
  ]

  it('groups hourly rows into ascending hour periods', () => {
    const periods = aggregateByPeriod(days, 'hour')
    expect(periods.map(period => period.period)).toEqual([
      '2026-11-10T09', '2026-11-10T10', '2026-11-11T09',
    ])
    expect(periods[0]?.models['lakala/m']?.inputTokens).toBe(2)
    expect(periods[0]?.models['lakala/other']?.inputTokens).toBe(1)
    expect(periods[1]?.models['lakala/m']?.inputTokens).toBe(5)
    expect(periods[2]?.models['lakala/m']?.inputTokens).toBe(3)
  })

  it('groups by day when hour detail is present', () => {
    const periods = aggregateByPeriod(days, 'day')
    expect(periods.map(period => period.period)).toEqual(['2026-11-10', '2026-11-11'])
    expect(periods[0]?.models['lakala/m']?.inputTokens).toBe(7)
  })

  it('groups by ISO week', () => {
    const periods = aggregateByPeriod(days, 'week')
    expect(periods).toHaveLength(1)
    expect(periods[0]?.period).toBe('2026-W46')
    expect(periods[0]?.models['lakala/m']?.inputTokens).toBe(10)
  })

  it('contributes nothing for a model without hour detail in hour granularity', () => {
    const withoutHours: UsageModelSummary = {
      provider: 'lakala', model: 'm', ...totals(4),
    }
    const periods = aggregateByPeriod([daySummary('2026-11-10', [withoutHours])], 'hour')
    expect(periods).toEqual([])
  })
})
