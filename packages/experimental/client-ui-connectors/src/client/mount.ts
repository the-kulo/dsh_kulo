/** The Connectors tab (custom MCP servers section, add and import actions) and the Skills tab, over the generated `connectors` Remote. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-plugin-manager/types'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-connectors/remote'
import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import type { InvocationChange, SkillCreateInput, SkillDocumentChange, SkillQuery } from '@deepseek-ai/dsh-skill-market/types'
import { AddServerAction } from './AddServerAction.tsx'
import { ConnectorsController } from './connectors-store.ts'
import { ConnectorsTab } from './ConnectorsTab.tsx'
import { CustomServersController } from './custom-servers-store.ts'
import { CustomServersSection } from './CustomServersSection.tsx'
import { ImportServersController } from './import-store.ts'
import { ImportServersAction } from './ImportServersAction.tsx'
import { SkillsTab } from './SkillsTab.tsx'
import type { SkillsTabInjected } from './SkillsTab.tsx'
import { en, ja, es, fr, de, ru, pt, zh } from './locales.ts'
import { en as skillsEn, zh as skillsZh } from './skills-locales.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'connectors'
/** Dictionary namespace owned by the Skills tab. */
const SKILLS_NS = 'connectors.skills'
/** The tab's id in `plugins.tab`. */
const TAB = 'connectors'
/** The Skills tab's id in `plugins.tab`. */
const SKILLS_TAB = 'skills'
/** The add action's id in `connectors.actions`. */
const ADD_SERVER = 'add-server'
/** The import action's id in `connectors.actions`. */
const IMPORT_SERVERS = 'import-servers'

/** Unwrap one Remote result, reporting the failure code a reader can act on. */
async function value<T>(result: Promise<RemoteResult<T>>): Promise<T> {
  const answer = await result
  if (!answer.ok) throw new Error(`${answer.error.code}: ${answer.error.message}`)
  return answer.value
}

/** Services the tab and its state reads need. */
export const inject = ['slots', 'locale', 'remote', 'remote.pluginManager']

/**
 * Contribute the Connectors tab and follow the Host's bundle changes, then mount the `connectors` Remote and add the
 * custom servers section with its add and import actions once the manager's Remote exists.
 * @param ctx - the browser plugin context.
 * @param contribution - the generated `connectors` Remote definitions.
 * @returns the disposer that withdraws the section and its actions before their Remote.
 */
export async function mountConnectors(ctx: ClientContext, contribution: TypertRemoteContribution): Promise<() => Promise<void>> {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'connectors: dictionaries')
  const controller = new ConnectorsController(ctx)
  ctx.effect(() => () => { controller.dispose() }, 'connectors: controller')
  ctx.effect(() => {
    const disposers = [
      ctx.remote.$on('plugin-manager/changed', () => { controller.changed() }),
      ctx.on('connection/reset', () => { controller.changed() }),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'connectors: host invalidations')
  const face = controller.face(process.env.DSH_CLIENT_VERSION)
  const t = ctx.locale.bind(NS)
  ctx.slots.inject('plugins.tab', () => ctx.slots.register({
    name: 'plugins.tab', id: TAB, order: 10, label: () => t('title'), locale: NS, inject: () => face,
    children: {
      'connectors.actions': { kind: 'list', scope: 'root' },
      'connectors.custom': { kind: 'single', scope: 'root' },
    },
  }, ConnectorsTab))
  const unmountRemote = await ctx.remote.$mount(contribution)
  // A profile without the MCP manager keeps the tab without the section and its actions.
  const custom = ctx.inject(['remote.connectors', 'remote.mcpManager'], (scope) => {
    const servers = new CustomServersController(scope)
    scope.effect(() => async () => { await servers.dispose() }, 'connectors: custom servers')
    const section = servers.face()
    scope.slots.inject('connectors.custom', () => scope.slots.register({
      name: 'connectors.custom', locale: NS, inject: () => section,
    }, CustomServersSection))
    scope.slots.inject('connectors.actions', () => scope.slots.register({
      name: 'connectors.actions', id: ADD_SERVER, locale: NS, inject: () => section,
    }, AddServerAction))
    const imports = new ImportServersController(scope)
    scope.effect(() => () => { imports.dispose() }, 'connectors: import')
    const importing = imports.face(servers.store)
    // The import action stands before the add action.
    scope.slots.inject('connectors.actions', () => scope.slots.register({
      name: 'connectors.actions', id: IMPORT_SERVERS, order: -1, locale: NS, inject: () => importing,
    }, ImportServersAction))
  })
  // A profile without the skill market shows no Skills tab at all.
  const skills = ctx.inject(['remote.skillMarket'], (scope) => {
    scope.effect(() => scope.locale.register(SKILLS_NS, { zh: skillsZh, en: skillsEn }), 'connectors: skills dictionaries')
    const remote = scope.remote.skillMarket
    const injected = (): SkillsTabInjected => ({
      indexes: () => value(remote.listIndexes()),
      setIndexes: urls => value(remote.setIndexes([...urls])),
      search: (url: string, query: SkillQuery) => value(remote.search(url, query)),
      install: (url: string, name: string) => value(remote.installSkill(url, name)).then(() => undefined),
      setInvocation: (name: string, change: InvocationChange) => value(remote.setInvocation(name, change)),
      skills: () => value(remote.skills()),
      createSkill: (input: SkillCreateInput) => value(remote.createSkill(input)),
      readSkill: (name: string) => value(remote.readSkill(name)),
      updateSkill: (name: string, change: SkillDocumentChange) => value(remote.updateSkill(name, change)),
      deleteSkill: (name: string) => value(remote.deleteSkill(name)),
      subscribe: listener => scope.remote.$on('skill-market/changed', listener),
      resolveText: text => scope.locale.resolveText(text),
    })
    const skillsT = scope.locale.bind(SKILLS_NS)
    scope.slots.inject('plugins.tab', () => scope.slots.register({
      name: 'plugins.tab', id: SKILLS_TAB, order: 20, label: () => skillsT('title'), locale: SKILLS_NS, inject: injected,
    }, SkillsTab))
  })
  return async () => {
    await custom.dispose()
    await skills.dispose()
    await unmountRemote()
  }
}
