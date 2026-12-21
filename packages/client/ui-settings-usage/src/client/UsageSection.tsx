/**
 * Settings dashboard for provider-reported token usage.
 * @module @deepseek-ai/dsh-client-ui-settings-usage/client/UsageSection
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Button, IconGaugeOutlineRegular, IconInfoOutlineRegular, IconWarningTriangleOutlineRegular, StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { UsageSummary, UsageSummaryRequest } from '../types.ts'
import { shanghaiDay } from '../usage.ts'
import {
  collectModelKeys, filterDays, filterDaysByModels, granularityForRange, resolveRange, sumDays,
  type UsageGranularity, type UsageRangePreset,
} from './usageAggregate.ts'
import type { UsageLocaleKey } from './locales.ts'
import { UsageSummaryCard } from './UsageSummaryCard.tsx'
import { UsageTimeRange } from './UsageTimeRange.tsx'
import { UsageTrendChart } from './UsageTrendChart.tsx'
import { UsageConsumptionChart } from './UsageConsumptionChart.tsx'
import { UsageRequestsChart } from './UsageRequestsChart.tsx'
import { UsageRankingChart } from './UsageRankingChart.tsx'
import { UsageCacheTable } from './UsageCacheTable.tsx'
import css from './UsageSection.module.css'

/** Remote face injected by the Client plugin. */
export interface UsageSectionInjected {
  /** Read one inclusive Shanghai-day range. */
  readonly summary: (request: UsageSummaryRequest) => Promise<UsageSummary>
}

/** Props supplied by the Settings slot renderer. */
export type UsageSectionProps = PropsRuntime<'settings.section'>
  & PropsLocale<'settings.usage'>
  & InjectFace<UsageSectionInjected>

type LoadState =
  | { readonly status: 'loading' | 'error'; readonly snapshot?: UsageSummary }
  | { readonly status: 'ready'; readonly snapshot: UsageSummary }

type UsageTab = 'consumption' | 'trend' | 'requests' | 'rank' | 'cache'

/** Filter values the query button commits to every chart and table. */
interface UsageFilters {
  readonly preset: UsageRangePreset
  readonly customFrom: string
  readonly customTo: string
  readonly models: ReadonlySet<string>
}

const TABS: readonly { readonly id: UsageTab; readonly labelKey: UsageLocaleKey }[] = [
  { id: 'consumption', labelKey: 'tabConsumption' },
  { id: 'trend', labelKey: 'tabTrend' },
  { id: 'requests', labelKey: 'tabRequestDist' },
  { id: 'rank', labelKey: 'tabRequestRank' },
  { id: 'cache', labelKey: 'tabCacheAnalysis' },
]

const GRANULARITY_KEYS: Record<UsageGranularity, UsageLocaleKey> = {
  hour: 'granularityHour',
  day: 'granularityDay',
  week: 'granularityWeek',
}

const NO_MODELS: ReadonlySet<string> = new Set<string>()

const INITIAL_FILTERS: UsageFilters = {
  preset: '30d', customFrom: '', customTo: '', models: NO_MODELS,
}

/** Centered light empty/loading/error surface: an icon plus one line of copy. */
function StateBlock({ icon, children }: {
  readonly icon: React.ReactNode
  readonly children: React.ReactNode
}): React.ReactElement {
  return (
    <div className={css.stateBlock}>
      <span className={css.stateIcon}>{icon}</span>
      <div className={css.stateBody}>{children}</div>
    </div>
  )
}

/** Milliseconds between Host refreshes while the section stays mounted. */
export const REFRESH_INTERVAL_MS = 5_000

/** Render the usage Settings section. */
export function UsageSection({ summary, t }: UsageSectionProps): React.ReactElement {
  const today = shanghaiDay(Date.now())
  const [draft, setDraft] = useState<UsageFilters>(INITIAL_FILTERS)
  const [applied, setApplied] = useState<UsageFilters>(INITIAL_FILTERS)
  const [tab, setTab] = useState<UsageTab>('consumption')
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const inFlight = useRef(false)
  const mounted = useRef(true)

  const load = useCallback((showLoading: boolean): void => {
    if (inFlight.current) return
    inFlight.current = true
    if (showLoading) {
      setState(previous => ({ status: 'loading', ...'snapshot' in previous ? { snapshot: previous.snapshot } : {} }))
    }
    void summary({}).then(
      (snapshot) => { if (mounted.current) setState({ status: 'ready', snapshot }) },
      () => {
        if (mounted.current) {
          setState(previous => ({ status: 'error', ...'snapshot' in previous ? { snapshot: previous.snapshot } : {} }))
        }
      },
    ).finally(() => { inFlight.current = false })
  }, [summary])

  useEffect(() => {
    mounted.current = true
    load(true)
    const timer = setInterval(() => { load(false) }, REFRESH_INTERVAL_MS)
    return () => {
      mounted.current = false
      clearInterval(timer)
    }
  }, [load])

  const locale = t('locale')
  const format = useCallback((value: number): string => new Intl.NumberFormat(locale).format(value), [locale])
  const formatPercent = useCallback((value: number): string =>
    new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(value), [locale])
  const formatCompact = useMemo(() =>
    new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }), [locale])
  const formatDate = useCallback((value: string): string =>
    new Intl.DateTimeFormat(locale, {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: 'short', day: 'numeric', weekday: 'short',
    }).format(new Date(`${value}T00:00:00.000Z`)), [locale])
  const formatHour = useCallback((value: string): string => `${value.slice(11, 13)}:00`, [])
  const formatHourFull = useCallback(
    (value: string): string => `${value.slice(0, 10)} ${value.slice(11, 13)}:00`,
    [],
  )
  const formatAxisDate = useCallback((value: string): string =>
    value.includes('T')
      ? formatHour(value)
      : value.includes('W')
        ? t('weekLabel', { week: value.slice(value.indexOf('W') + 1) })
        : new Intl.DateTimeFormat(locale, {
          timeZone: 'Asia/Shanghai', month: 'short', day: 'numeric',
        }).format(new Date(`${value}T00:00:00.000Z`)), [locale, t, formatHour])

  const snapshot = state.snapshot
  const empty = snapshot !== undefined
    && snapshot.days.every(day => day.providers.every(provider => provider.models.length === 0))

  const allModels = useMemo(
    () => snapshot === undefined ? [] : collectModelKeys(snapshot.days),
    [snapshot],
  )

  const range = useMemo(
    () => resolveRange(today, applied.preset, applied.customFrom || undefined, applied.customTo || undefined),
    [today, applied],
  )
  const scopedDays = useMemo(
    () => snapshot === undefined
      ? []
      : filterDaysByModels(filterDays(snapshot.days, range), applied.models),
    [snapshot, range, applied.models],
  )
  const totals = useMemo(() => sumDays(scopedDays), [scopedDays])
  const granularity: UsageGranularity = useMemo(
    () => granularityForRange(applied.preset, range.from, range.to),
    [applied.preset, range],
  )

  const formatRowTime = useCallback(
    (period: string, date?: string): string =>
      granularity === 'hour' ? formatHourFull(period) : formatAxisDate(date ?? period),
    [granularity, formatAxisDate, formatHourFull],
  )

  function handleRangeChange(preset: UsageRangePreset, from?: string, to?: string): void {
    setDraft(previous => ({ ...previous, preset, customFrom: from ?? '', customTo: to ?? '' }))
  }

  function handleQuery(): void {
    // Filters narrow the snapshot already on the client; only a reload re-reads
    // the Host cache, so applying them stays instant.
    setApplied(draft)
  }

  function retry(): void {
    load(true)
  }

  return (
    <section className={css.section} aria-busy={state.status === 'loading'}>
      <header className={css.header}>
        <div><h2 className={css.title}>{t('title')}</h2></div>
      </header>

      <UsageTimeRange
        preset={draft.preset}
        customFrom={draft.customFrom}
        customTo={draft.customTo}
        today={today}
        t={t}
        onChange={handleRangeChange}
        selectedModels={draft.models}
        allModels={allModels}
        onModelsChange={(models) => { setDraft(previous => ({ ...previous, models })) }}
        onQuery={handleQuery}
      />

      {state.status === 'error'
        ? (snapshot === undefined
          ? (
            <StateBlock icon={<IconWarningTriangleOutlineRegular size={22} className={css.stateIconError} />}>
              <p className={css.stateText}>{t('loadFailed')}</p>
              <Button size="sm" variant="outline" onClick={retry}>{t('retry')}</Button>
            </StateBlock>
          )
          : (
            <div className={`${css.banner} ${css.bannerError}`} role="alert">
              <IconWarningTriangleOutlineRegular size={16} className={css.bannerIcon} />
              <span className={css.bannerText}>{t('loadFailed')}</span>
              <Button size="sm" variant="outline" onClick={retry}>{t('retry')}</Button>
            </div>
          ))
        : null}
      {state.status === 'loading' && snapshot === undefined
        ? (
          <StateBlock icon={<StateDot state="ongoing" size={20} />}>
            <p className={css.stateText}>{t('loading')}</p>
          </StateBlock>
        )
        : null}
      {snapshot?.incomplete === true
        ? (
          <div className={`${css.banner} ${css.bannerWarn}`}>
            <IconInfoOutlineRegular size={16} className={css.bannerIcon} />
            <span className={css.bannerText}>{t('incomplete')}</span>
          </div>
        )
        : null}

      {snapshot !== undefined && !empty
        ? (
          <>
            <UsageSummaryCard totals={totals} t={t} format={format} formatPercent={formatPercent} />
            <div className={css.panel}>
              <div className={css.panelHeader}>
                <div className={css.detailTabs} role="tablist" aria-label={t('title')}>
                  {TABS.map(entry => (
                    <button
                      key={entry.id}
                      type="button"
                      role="tab"
                      aria-selected={tab === entry.id}
                      className={css.detailTab}
                      data-active={tab === entry.id ? 'true' : undefined}
                      onClick={() => { setTab(entry.id) }}
                    >
                      {t(entry.labelKey)}
                    </button>
                  ))}
                </div>
                <span className={css.granularityCaption}>{t(GRANULARITY_KEYS[granularity])}</span>
              </div>
              <div className={css.panelBody}>
                {tab === 'consumption'
                  ? (
                    <UsageConsumptionChart
                      days={scopedDays}
                      granularity={granularity}
                      t={t}
                      formatCompact={formatCompact}
                      formatAxisDate={formatAxisDate}
                      formatHourFull={formatHourFull}
                    />
                  )
                  : null}
                {tab === 'trend'
                  ? (
                    <UsageTrendChart
                      days={scopedDays}
                      granularity={granularity}
                      t={t}
                      format={format}
                      formatDate={formatDate}
                      formatAxisDate={formatAxisDate}
                      formatHour={formatHour}
                    />
                  )
                  : null}
                {tab === 'requests'
                  ? (
                    <UsageRequestsChart
                      days={scopedDays}
                      t={t}
                      format={format}
                      formatPercent={formatPercent}
                    />
                  )
                  : null}
                {tab === 'rank'
                  ? <UsageRankingChart days={scopedDays} t={t} formatCompact={formatCompact} />
                  : null}
                {tab === 'cache'
                  ? (
                    <UsageCacheTable
                      days={scopedDays}
                      granularity={granularity}
                      t={t}
                      format={format}
                      formatPercent={formatPercent}
                      formatRowTime={formatRowTime}
                    />
                  )
                  : null}
              </div>
            </div>
          </>
        )
        : null}

      {state.status !== 'loading' && empty
        ? (
          <StateBlock icon={<IconGaugeOutlineRegular size={22} />}>
            <strong className={css.stateTitle}>{t('emptyTitle')}</strong>
            <p className={css.stateText}>{t('emptyDescription')}</p>
          </StateBlock>
        )
        : null}
    </section>
  )
}
