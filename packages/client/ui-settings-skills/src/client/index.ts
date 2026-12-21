/**
 * Skills settings page, browser half: registers the `settings.section` entry
 * whose data and actions come from the generated `skillMarket` Remote namespace.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: the forwarded `skill-market/changed` declaration and Remote result vocabulary.
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InvocationChange, SkillCreateInput, SkillDocumentChange, SkillQuery } from '@deepseek-ai/dsh-skill-market/types'
import { SkillsSection } from './SkillsSection.tsx'
import type { SkillsSectionInjected } from './SkillsSection.tsx'
import { en, zh, type SkillsLocaleKey } from './locales.ts'

export type { SkillsSectionInjected, SkillsSectionProps } from './SkillsSection.tsx'
export type { SkillsLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Skills Settings page copy. */
    'settings.skills': SkillsLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'settings.skills'

/** Services the section reads. */
export const inject = ['slots', 'locale', 'remote', 'remote.skillMarket']

/** Unwrap one Remote result, reporting the failure code a reader can act on. */
async function value<T>(result: Promise<RemoteResult<T>>): Promise<T> {
  const answer = await result
  if (!answer.ok) throw new Error(`${answer.error.code}: ${answer.error.message}`)
  return answer.value
}

/**
 * Mount the skills Settings section.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-skills: dictionaries')
  const remote = ctx.remote.skillMarket
  const injected = (): SkillsSectionInjected => ({
    indexes: () => value(remote.listIndexes()),
    setIndexes: (urls) => value(remote.setIndexes([...urls])),
    search: (url: string, query: SkillQuery) => value(remote.search(url, query)),
    install: (url: string, name: string) => value(remote.installSkill(url, name)).then(() => undefined),
    setInvocation: (name: string, change: InvocationChange) => value(remote.setInvocation(name, change)),
    skills: () => value(remote.skills()),
    createSkill: (input: SkillCreateInput) => value(remote.createSkill(input)),
    readSkill: (name: string) => value(remote.readSkill(name)),
    updateSkill: (name: string, change: SkillDocumentChange) => value(remote.updateSkill(name, change)),
    deleteSkill: (name: string) => value(remote.deleteSkill(name)),
    subscribe: (listener) => ctx.remote.$on('skill-market/changed', listener),
    resolveText: (text) => ctx.locale.resolveText(text),
  })
  const t = ctx.locale.bind(NS)
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'skills', order: 35, label: () => t('title'), locale: NS, inject: injected,
  }, SkillsSection))
}
