// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { SkillIndexSummary, SkillListingEntry, SkillMarketSkills, SkillSearchResult } from '@deepseek-ai/dsh-skill-market/types'
import { SkillsTab, type SkillsTabInjected, type SkillsTabProps } from '../src/client/SkillsTab.tsx'
import { en, type SkillsLocaleKey } from '../src/client/skills-locales.ts'

afterEach(cleanup)

function translator(dictionary: Record<SkillsLocaleKey, string>): SkillsTabProps['t'] {
  return ((key: SkillsLocaleKey, params?: Record<string, string | number>): string =>
    Object.entries(params ?? {}).reduce<string>((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), dictionary[key])) as SkillsTabProps['t']
}

const INDEX_URL = 'https://example.com/skills.json'
const NEW_URL = 'https://other.example/skills.json'

const indexSummary: SkillIndexSummary = { url: INDEX_URL, title: { en: 'Example repo' } }

const listing: SkillListingEntry = {
  name: 'welcome',
  description: { en: 'Says hello' },
  keywords: [],
  labels: [],
  files: [{ path: 'SKILL.md', url: 'https://example.com/welcome/SKILL.md' }],
  installation: { status: 'not-installed' },
}

const searchResult: SkillSearchResult = {
  url: INDEX_URL,
  title: { en: 'Example repo' },
  metadata: { labels: {} },
  fetchedAt: 1,
  entries: [listing],
  total: 1,
  nextOffset: null,
}

const catalog: SkillMarketSkills = {
  managed: [{
    name: 'greet', indexUrl: INDEX_URL, installedAt: 1, files: ['SKILL.md'],
    invocation: { modelInvocable: true, userInvocable: true },
  }],
  visible: [
    {
      name: 'greet', description: 'Says hello', invocation: { modelInvocable: true, userInvocable: true },
      source: 'user-dsh', provider: 'user', managed: true, writable: true,
    },
    {
      name: 'local-note', description: 'A local skill', invocation: { modelInvocable: true, userInvocable: false },
      source: 'project-agents', provider: 'project', managed: false, writable: true,
    },
  ],
  scope: { preset: 'default', cwd: '/work' },
}

type InjectedOverrides = Partial<Record<keyof SkillsTabInjected, unknown>>

function renderTab(overrides: InjectedOverrides = {}) {
  const base = {
    indexes: vi.fn(async () => [indexSummary]),
    setIndexes: vi.fn(async () => undefined),
    search: vi.fn(async () => searchResult),
    install: vi.fn(async () => undefined),
    deleteSkill: vi.fn(async () => undefined),
    createSkill: vi.fn(async () => undefined),
    readSkill: vi.fn(async () => ({
      name: 'local-note', description: 'A local skill', invocation: { modelInvocable: true, userInvocable: false },
      content: 'Body', source: 'project-agents' as const, provider: 'project', writable: true,
    })),
    updateSkill: vi.fn(async () => undefined),
    setInvocation: vi.fn(async () => undefined),
    skills: vi.fn(async () => catalog),
    subscribe: vi.fn(() => () => {}),
    resolveText: (text: { en?: string }): string => text.en ?? '',
  }
  const injected = Object.assign(base, overrides) as unknown as SkillsTabInjected
  render(<SkillsTab {...({ t: translator(en), ...injected } as SkillsTabProps)} />)
  return { injected }
}

const skillRow = (name: string): HTMLElement => document.querySelector(`[data-skill="${name}"]`) as HTMLElement
const installedRow = (name: string): HTMLElement => document.querySelector(`[data-installed="${name}"]`) as HTMLElement
const repoRow = (url: string): HTMLElement => document.querySelector(`[data-repo="${url}"]`) as HTMLElement

it('renders the discover rows of every configured repository once the debounced search answers', async () => {
  const { injected } = renderTab()
  await vi.waitFor(() => { expect(skillRow('welcome')).not.toBeNull() })
  expect(injected.search).toHaveBeenCalledExactlyOnceWith(INDEX_URL, { sort: { kind: 'relevance' }, offset: 0, limit: 100 })
  expect(within(skillRow('welcome')).getByText('Says hello')).toBeTruthy()
  expect(within(skillRow('welcome')).getByText('Example repo')).toBeTruthy()
  expect(within(skillRow('welcome')).getByRole('button', { name: 'Install' })).toBeTruthy()
  // The installed skills keep their invocation switches, and the repositories list the configured index.
  expect(within(installedRow('greet')).getByRole('switch', { name: 'Model can invoke' })).toBeTruthy()
  expect(within(repoRow(INDEX_URL)).getByText('Example repo')).toBeTruthy()
})

it('offers no Install on a row the catalog already holds', async () => {
  renderTab({ search: vi.fn(async () => ({ ...searchResult, entries: [{ ...listing, name: 'greet', installation: { status: 'installed', installedAt: 1 } }] })) })
  await vi.waitFor(() => { expect(skillRow('greet')).not.toBeNull() })
  const button = within(skillRow('greet')).getByRole('button', { name: 'Installed' }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
})

it('installs a listed skill through its row', async () => {
  const { injected } = renderTab()
  await vi.waitFor(() => { expect(skillRow('welcome')).not.toBeNull() })
  fireEvent.click(within(skillRow('welcome')).getByRole('button', { name: 'Install' }))
  expect(injected.install).toHaveBeenCalledExactlyOnceWith(INDEX_URL, 'welcome')
})

it('switches a managed skill\'s invocation and uninstalls it', async () => {
  const { injected } = renderTab()
  await vi.waitFor(() => { expect(installedRow('greet')).not.toBeNull() })
  fireEvent.click(within(installedRow('greet')).getByRole('switch', { name: 'Model can invoke' }))
  expect(injected.setInvocation).toHaveBeenCalledExactlyOnceWith('greet', { modelInvocable: false })
  fireEvent.click(within(installedRow('greet')).getByRole('button', { name: 'Uninstall' }))
  expect(injected.deleteSkill).toHaveBeenCalledExactlyOnceWith('greet')
})

it('opens the editor of a writable local skill and removes it after the confirmation', async () => {
  const { injected } = renderTab()
  await vi.waitFor(() => { expect(installedRow('local-note')).not.toBeNull() })
  fireEvent.click(within(installedRow('local-note')).getByRole('button', { name: 'Edit' }))
  await vi.waitFor(() => { expect(injected.readSkill).toHaveBeenCalledExactlyOnceWith('local-note') })
  await vi.waitFor(() => { expect(screen.getByRole('heading', { name: 'Edit skill' })).toBeTruthy() })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('heading', { name: 'Edit skill' })).toBeNull()
  fireEvent.click(within(installedRow('local-note')).getByRole('button', { name: 'Delete' }))
  expect(screen.getByRole('heading', { name: 'Delete local-note' })).toBeTruthy()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
  await vi.waitFor(() => { expect(injected.deleteSkill).toHaveBeenCalledExactlyOnceWith('local-note') })
})

it('adds a repository through the dialog and removes one from its row', async () => {
  const { injected } = renderTab()
  await vi.waitFor(() => { expect(repoRow(INDEX_URL)).not.toBeNull() })
  fireEvent.click(screen.getByRole('button', { name: 'Add repository' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Add repository' }), { target: { value: NEW_URL } })
  fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
  await vi.waitFor(() => { expect(injected.setIndexes).toHaveBeenCalledExactlyOnceWith([INDEX_URL, NEW_URL]) })
  await vi.waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
  fireEvent.click(within(repoRow(INDEX_URL)).getByRole('button', { name: 'Remove' }))
  expect(injected.setIndexes).toHaveBeenLastCalledWith([])
})

it('reports a failed load with a retry and reads again', async () => {
  const { injected } = renderTab({ skills: vi.fn(async () => { throw new Error('registry offline') }) })
  await vi.waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('registry offline') })
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await vi.waitFor(() => { expect(screen.queryByRole('alert')).toBeNull() })
  expect(injected.skills).toHaveBeenCalledTimes(2)
})
