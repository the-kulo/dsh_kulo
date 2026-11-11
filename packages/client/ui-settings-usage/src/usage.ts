/** Shared Shanghai time formatting and wire aggregation for the usage dashboard. */

import type {
  UsageBucketSummary, UsageDaySummary, UsageHourSummary, UsageProviderSummary, UsageSummary, UsageTotals,
} from './types.ts'

const dayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
})

/**
 * Empty token totals.
 * @returns A new totals object with every token and request counter set to zero.
 */
export function zeroUsage(): UsageTotals {
  return { inputTokens: 0, cachedTokens: 0, outputTokens: 0, totalTokens: 0, requests: 0 }
}

/**
 * Add token totals without inferring unavailable buckets.
 * @param left Totals to use as the base.
 * @param right Totals to add to or subtract from the base.
 * @param direction Multiplier for the right-hand totals; defaults to one, and minus one removes a prior sample.
 * @returns A new totals object; neither input is modified.
 */
export function addUsage(left: UsageTotals, right: UsageTotals, direction = 1): UsageTotals {
  return {
    inputTokens: left.inputTokens + direction * right.inputTokens,
    cachedTokens: left.cachedTokens + direction * right.cachedTokens,
    outputTokens: left.outputTokens + direction * right.outputTokens,
    totalTokens: left.totalTokens + direction * right.totalTokens,
    requests: left.requests + direction * right.requests,
  }
}

/**
 * Total prompt tokens: uncached input plus cached reads and writes.
 * @param totals - Totals whose `inputTokens` excludes cached prompt tokens.
 * @returns The full prompt token count.
 */
export function totalInputTokens(totals: UsageTotals): number {
  return totals.inputTokens + totals.cachedTokens
}

/** Asia/Shanghai is a fixed UTC+8 zone, so its hour needs no time-zone database. */
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000

/**
 * Format an epoch timestamp as its Asia/Shanghai calendar day.
 * @param time Epoch timestamp in milliseconds.
 * @returns The calendar day in `YYYY-MM-DD` format.
 */
export function shanghaiDay(time: number): string {
  const parts = Object.fromEntries(dayFormat.formatToParts(new Date(time)).map(part => [part.type, part.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

/**
 * Format an epoch timestamp as its Asia/Shanghai clock hour.
 * @param time Epoch timestamp in milliseconds.
 * @returns The hour of day, 0–23.
 */
export function shanghaiHour(time: number): number {
  return new Date(time + SHANGHAI_OFFSET_MS).getUTCHours()
}

/**
 * Validate one ISO calendar date and return it unchanged.
 * @param value Calendar day in `YYYY-MM-DD` format.
 * @returns The validated date string.
 * @throws {TypeError} If the value is not an existing calendar day in the required format.
 */
export function requireDay(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError(`invalid calendar day "${value}"`)
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TypeError(`invalid calendar day "${value}"`)
  }
  return value
}

/**
 * Aggregate cached hourly route rows into provider cards and daily totals.
 * @param rows Usage rows keyed by day, hour, provider, and model.
 * @param from Optional inclusive lower calendar-day bound.
 * @param to Optional inclusive upper calendar-day bound.
 * @param incomplete Whether usage with an unavailable provider or model was omitted.
 * @returns A summary with days in descending date order and providers and model routes sorted by name.
 * @throws {TypeError} If either date bound is invalid or the range is reversed.
 */
export function summarizeUsage(
  rows: readonly UsageBucketSummary[],
  from?: string,
  to?: string,
  incomplete = false,
): UsageSummary {
  if (from !== undefined) requireDay(from)
  if (to !== undefined) requireDay(to)
  if (from !== undefined && to !== undefined && from > to) throw new TypeError('usage date range is reversed')
  interface MutableModel {
    readonly provider: string
    readonly model: string
    totals: UsageTotals
    readonly hours: Map<number, UsageTotals>
  }
  type MutableProvider = Omit<UsageProviderSummary, 'models'> & { models: MutableModel[] }
  type MutableDay = Omit<UsageDaySummary, 'providers'> & { providers: MutableProvider[] }
  const days = new Map<string, MutableDay>()
  for (const row of rows) {
    if ((from !== undefined && row.date < from) || (to !== undefined && row.date > to)) continue
    let day = days.get(row.date)
    if (day === undefined) {
      day = { date: row.date, ...zeroUsage(), providers: [] }
      days.set(row.date, day)
    }
    Object.assign(day, addUsage(day, row))
    const family = providerFamily(row.provider, row.model)
    let provider = day.providers.find(candidate => candidate.id === family)
    if (provider === undefined) {
      provider = { id: family, ...zeroUsage(), models: [] }
      day.providers.push(provider)
    }
    Object.assign(provider, addUsage(provider, row))
    let model = provider.models.find(candidate => candidate.provider === row.provider && candidate.model === row.model)
    if (model === undefined) {
      model = { provider: row.provider, model: row.model, totals: zeroUsage(), hours: new Map() }
      provider.models.push(model)
    }
    model.totals = addUsage(model.totals, row)
    model.hours.set(row.hour, addUsage(model.hours.get(row.hour) ?? zeroUsage(), row))
  }
  for (const day of days.values()) {
    day.providers.sort((left, right) => left.id.localeCompare(right.id))
    for (const provider of day.providers) {
      provider.models.sort((left, right) => left.provider.localeCompare(right.provider) || left.model.localeCompare(right.model))
    }
  }
  return {
    timeZone: 'Asia/Shanghai',
    days: [...days.values()]
      .sort((left, right) => right.date.localeCompare(left.date))
      .map(day => ({
        date: day.date,
        inputTokens: day.inputTokens,
        cachedTokens: day.cachedTokens,
        outputTokens: day.outputTokens,
        totalTokens: day.totalTokens,
        requests: day.requests,
        providers: day.providers.map(provider => ({
          id: provider.id,
          inputTokens: provider.inputTokens,
          cachedTokens: provider.cachedTokens,
          outputTokens: provider.outputTokens,
          totalTokens: provider.totalTokens,
          requests: provider.requests,
          models: provider.models.map(model => ({
            provider: model.provider,
            model: model.model,
            inputTokens: model.totals.inputTokens,
            cachedTokens: model.totals.cachedTokens,
            outputTokens: model.totals.outputTokens,
            totalTokens: model.totals.totalTokens,
            requests: model.totals.requests,
            hours: [...model.hours.entries()]
              .sort(([left], [right]) => left - right)
              .map(([hour, totals]): UsageHourSummary => ({ hour, ...totals })),
          })),
        })),
      })),
    incomplete,
  }
}

/**
 * Classify named product routes while preserving their actual route in model details.
 * @param provider Provider name from the actual model route.
 * @param model Model name from the actual route.
 * @returns The matching `lakala` or `kimi` product family, or `other` for an unrecognized route.
 */
export function providerFamily(provider: string, model: string): UsageProviderSummary['id'] {
  const route = `${provider}/${model}`.toLocaleLowerCase()
  if (route.includes('lakala')) return 'lakala'
  if (route.includes('kimi') || route.includes('moonshot')) return 'kimi'
  return 'other'
}
