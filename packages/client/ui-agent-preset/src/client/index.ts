/**
 * Agent-preset display dictionaries.
 *
 * There is one composition, so the mode/preset selection surfaces are gone.
 * What remains is the `settings.agentPreset` locale namespace and the display
 * fold re-export that other surfaces (the plugin inventory) use to name the
 * built-in preset.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { en, zh, type AgentPresetSettingsKey } from './locales.ts'

export { isBuiltInPreset, presetDisplayText } from './locales.ts'
export type { AgentPresetSettingsKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Agent-preset display copy. */
    'settings.agentPreset': AgentPresetSettingsKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.agentPreset'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale']

/**
 * Register the preset display dictionaries.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-agent-preset: dictionaries')
}
