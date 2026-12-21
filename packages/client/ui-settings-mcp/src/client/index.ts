/**
 * MCP settings page, browser half: registers the `settings.section` entry whose
 * data and actions come from the generated `mcp` Remote namespace.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: the forwarded `mcp/changed` declaration and Remote result vocabulary.
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { McpSection } from './McpSection.tsx'
import type { McpSectionInjected } from './McpSection.tsx'
import { en, zh, type McpLocaleKey } from './locales.ts'

export type { McpSectionInjected, McpSectionProps } from './McpSection.tsx'
export type { McpLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** MCP Settings page copy. */
    'settings.mcp': McpLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'settings.mcp'

/** Services the section reads. */
export const inject = ['slots', 'locale', 'remote', 'remote.mcp']

/** Unwrap one Remote result, reporting the failure code a reader can act on. */
async function value<T>(result: Promise<RemoteResult<T>>): Promise<T> {
  const answer = await result
  if (!answer.ok) throw new Error(`${answer.error.code}: ${answer.error.message}`)
  return answer.value
}

/**
 * Mount the MCP Settings section.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-mcp: dictionaries')
  const remote = ctx.remote.mcp
  const injected = (): McpSectionInjected => ({
    servers: () => value(remote.servers()),
    setServers: (servers) => value(remote.setServers([...servers])).then(() => undefined),
    subscribe: (listener) => ctx.remote.$on('mcp/changed', listener),
  })
  const t = ctx.locale.bind(NS)
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'mcp', order: 37, label: () => t('title'), locale: NS, inject: injected,
  }, McpSection))
}
