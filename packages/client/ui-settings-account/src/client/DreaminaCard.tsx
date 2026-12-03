/** 即梦 account card: the DeepSeek account card's structure over the CLI-reported account. */
import { Button, IconRightUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { DreaminaAccountUnavailable } from '@deepseek-ai/dsh-dreamina-account/types'
import type { AccountKey } from './locales.ts'
import type { DreaminaSnapshot } from './dreamina-snapshot.ts'
import css from './DreaminaCard.module.css'

/** 即梦 web home for this CLI edition; the card's account link target. */
const DREAMINA_HOME_URL = 'https://jimeng.jianying.com'

/** Copy key for each reason a read can fail; every reason has one. */
const UNAVAILABLE_COPY: Record<DreaminaAccountUnavailable['reason'], AccountKey> = {
  disabled: 'dreaminaUnavailableDisabled',
  'cli-not-found': 'dreaminaUnavailableCliNotFound',
  'not-signed-in': 'dreaminaUnavailableNotSignedIn',
  timeout: 'dreaminaUnavailableTimeout',
  failed: 'dreaminaUnavailableFailed',
}

/** Props of the 即梦 card, threaded by the account section that owns the read. */
export interface DreaminaCardProps {
  /** Account locale seat. */
  readonly t: PropsLocale<'settings.account'>['t']
  /** Latest read and its busy flag. */
  readonly snapshot: DreaminaSnapshot
  /** Read the account again. */
  readonly onSync: () => void
}

/**
 * Format one CLI instant in the active UI locale.
 * @param locale - BCP-47 tag owned by the account dictionary.
 * @param value - ISO-8601 instant reported by the CLI.
 * @param withTime - include the time of day for a read stamp.
 * @returns the localized date, or the raw instant when it cannot be parsed.
 */
function formatInstant(locale: string, value: string, withTime: boolean): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(locale, withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' }).format(date)
}

/**
 * @param props - localized copy, the latest read, and the sync action.
 * @returns the 即梦 card, or nothing before the first read settles.
 */
export function DreaminaCard({ t, snapshot, onSync }: DreaminaCardProps) {
  const locale = t('locale')
  const view = snapshot.view
  if (view === undefined) return null
  const ready = view.status === 'ready'
  const status = !ready ? t(UNAVAILABLE_COPY[view.reason])
    : view.vip ? `${t('dreaminaVip')}${view.vipLevel === null ? '' : ` · ${view.vipLevel}`}`
      : t('dreaminaNonMember')
  return <section className={css.section} aria-label={t('dreaminaTitle')}>
    <div className={css.card}>
      <div className={css.identity}>
        <span className={css.avatar}>{t('dreaminaGlyph')}</span>
        <div className={css.identityCopy}>
          <span className={css.name}>{ready ? view.displayName : t('dreaminaTitle')}</span>
          <span className={css.status}>{status}</span>
          {!ready && view.message !== null && <span className={css.diagnostic}>{view.message}</span>}
        </div>
      </div>
      <Button variant="outline" className={css.sync} disabled={snapshot.busy} onClick={onSync}>
        {snapshot.busy ? t('dreaminaSyncing') : t('dreaminaSync')}
      </Button>
    </div>
    {ready && <div className={css.balanceCard}>
      <div className={css.row}>
        <span>{t('dreaminaCredits')}</span>
        <span className={css.amount}>{view.credits}</span>
      </div>
      <div className={css.divider} />
      <div className={css.row}>
        <span>{t('dreaminaBatches')}</span>
        <span className={css.batchValue}>{`${String(view.batches.length)} ${t('dreaminaBatchUnit')}`}</span>
      </div>
      {view.batches.map(batch => <div className={css.batch} key={`${batch.expiresAt}${batch.available}`}>
        <span>{batch.available}</span>
        <span className={css.batchExpiry}>{formatInstant(locale, batch.expiresAt, false)}</span>
      </div>)}
      <div className={css.meta}>
        {view.vip && view.vipExpiresAt !== null &&
          <span>{t('dreaminaVipUntil')} {formatInstant(locale, view.vipExpiresAt, false)}</span>}
        <span>{t('dreaminaSyncedAt')} {formatInstant(locale, view.syncedAt, true)}</span>
      </div>
      <div className={css.divider} />
      <div className={css.row}>
        <span className={css.secondary}>{t('more')}</span>
        <div className={css.links}>
          <a className={css.linkButton} href={DREAMINA_HOME_URL} target="_blank" rel="noreferrer">
            {t('dreaminaHomeLink')}<IconRightUpOutlineRegular size={12} />
          </a>
        </div>
      </div>
    </div>}
  </section>
}
