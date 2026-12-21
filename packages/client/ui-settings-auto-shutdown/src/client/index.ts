/** General settings companion for the Host auto-shutdown configuration. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { AutoShutdownSettings, AutoShutdownToast, type AutoShutdownInjected } from './AutoShutdownSettings.tsx'
import { AutoShutdownSettingsController, type AutoShutdownSettings as AutoShutdownSettingsData } from './auto-shutdown-settings.ts'
import { en, zh } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Auto-shutdown preference copy. */
    'settings.autoShutdown': keyof typeof en
  }
}

/** Profile entry id of the Host auto-shutdown plugin. */
const NAMESPACE = 'auto-shutdown'

/** Services used by the browser companion. */
export const inject = ['slots', 'locale', 'configForms']

/**
 * Register the settings card while the Host auto-shutdown entry is served.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: Context): void {
  const locale = 'settings.autoShutdown'
  ctx.effect(() => ctx.locale.register(locale, { en, zh }))
  const form = ctx.configForms.get<AutoShutdownSettingsData>(NAMESPACE)
  const controller = new AutoShutdownSettingsController(form)
  const face = (): AutoShutdownInjected => ({
    hooks: { form, mutation: controller.state },
    setArmed: armed => controller.setArmed(armed),
    setIdleMinutes: minutes => controller.setIdleMinutes(minutes),
    setGraceSeconds: seconds => controller.setGraceSeconds(seconds),
    setDryRun: dryRun => controller.setDryRun(dryRun),
    dismiss: () => { controller.dismiss() },
  })
  ctx.effect(() => ctx.configForms.whileServed([NAMESPACE], () => ctx.slots.inject('settings.general.item', () =>
    ctx.slots.register({ name: 'settings.general.item', id: NAMESPACE, order: 95, locale, inject: face }, AutoShutdownSettings))))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'auto-shutdown-settings-toast', locale, inject: face,
  }, AutoShutdownToast))
}
