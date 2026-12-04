// @vitest-environment jsdom
/** Routing topology board: one request node, three ranked zone chains, reuse marks. */

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RoutingTopology } from '../src/client/RoutingTopology.tsx'
import type { ModelGatewayCardState, GatewayModelProfile, GatewayRouteEntry } from '../src/client/model-gateway-card-controller.ts'
import { en, type ModelGatewayTranslate } from '../src/client/locales.ts'

/** Resolve copy from this page's dictionary; unknown keys fall back to their name. */
const t: ModelGatewayTranslate = (key, params) => {
  const template = key in en ? en[key] : key
  return template.replace(/\{(\w+)\}/g, (match, name: string) => String(params?.[name] ?? match))
}

const profile = (model: string, level: 3 | 4): GatewayModelProfile => ({
  provider: 'lakala', model, level, inputModalities: ['text'], natures: [],
})

const route = (zone: GatewayRouteEntry['zone'], model: string): GatewayRouteEntry => ({
  zone, provider: 'lakala', model,
})

/** Table order is deliberately not ranking order, so the board must re-rank. */
const ranked: readonly GatewayRouteEntry[] = [
  route('workspace', 'deepseek-v4-flash'),
  route('workspace', 'deepseek-v4-pro'),
  route('quick-qa', 'deepseek-v4-pro'),
  route('quick-qa', 'k3'),
  route('secure', 'k3'),
]

function makeState(overrides: Partial<ModelGatewayCardState> = {}): ModelGatewayCardState {
  return {
    available: true,
    writable: true,
    dirty: false,
    invalid: false,
    saving: false,
    failed: false,
    enabled: true,
    routing: ranked,
    profiles: [profile('deepseek-v4-flash', 3), profile('deepseek-v4-pro', 4), profile('k3', 3)],
    conflicted: false,
    catalogProviders: ['lakala'],
    catalogModels: new Map([['lakala', ['deepseek-v4-flash', 'deepseek-v4-pro', 'k3']]]),
    catalogStatus: 'ready',
    ...overrides,
  }
}

function renderBoard(state = makeState()) {
  const onEdit = vi.fn()
  const onAdd = vi.fn()
  render(<RoutingTopology state={state} t={t} disabled={false} onEdit={onEdit} onAdd={onAdd} />)
  return { onEdit, onAdd }
}

/** The zone node pill, reached from its name so its count can be read in scope. */
function zoneNode(name: string): HTMLElement {
  const label = screen.getByText(name)
  return label.parentElement as HTMLElement
}

/** Accessible name the board gives one route node. */
function nodeName(model: string, rank: number): string {
  return t('routeNodeLabel', { model, provider: 'lakala', rank })
}

afterEach(cleanup)

describe('RoutingTopology', () => {
  it('fans one request node out to the three zones with their route counts', () => {
    renderBoard()
    expect(screen.getByText(en.topologySource)).toBeTruthy()
    expect(within(zoneNode(en.zoneQuickQa)).getByText('2')).toBeTruthy()
    expect(within(zoneNode(en.zoneWorkspace)).getByText('2')).toBeTruthy()
    expect(within(zoneNode(en.zoneSecure)).getByText('1')).toBeTruthy()
  })

  it('walks each zone chain best-first and numbers the failover ranks', () => {
    renderBoard()
    expect(screen.getByRole('button', { name: nodeName('deepseek-v4-pro', 1) })).toBeTruthy()
    expect(screen.getByRole('button', { name: nodeName('deepseek-v4-flash', 2) })).toBeTruthy()
    expect(screen.getByRole('button', { name: nodeName('k3', 2) })).toBeTruthy()
    expect(screen.getByRole('button', { name: nodeName('k3', 1) })).toBeTruthy()
  })

  it('marks a route that serves more than one zone', () => {
    renderBoard()
    // deepseek-v4-pro serves workspace + quick-qa; k3 serves quick-qa + secure.
    expect(screen.getAllByText(t('topologyReuse', { count: 2 }))).toHaveLength(2)
  })

  it('edits the table row that owns the clicked node', () => {
    const { onEdit } = renderBoard()
    fireEvent.click(screen.getByRole('button', { name: nodeName('deepseek-v4-flash', 2) }))
    expect(onEdit).toHaveBeenCalledWith(0)
    fireEvent.click(screen.getByRole('button', { name: nodeName('k3', 1) }))
    expect(onEdit).toHaveBeenCalledWith(4)
  })

  it('adds a route to the zone whose column owns the action', () => {
    const { onAdd } = renderBoard()
    const adds = screen.getAllByRole('button', { name: en.routingAdd })
    expect(adds).toHaveLength(3)
    fireEvent.click(adds[0]!)
    expect(onAdd).toHaveBeenCalledWith('quick-qa')
    fireEvent.click(adds[2]!)
    expect(onAdd).toHaveBeenCalledWith('secure')
  })

  it('says when a zone has no routes yet', () => {
    renderBoard(makeState({ routing: [] }))
    expect(screen.getAllByText(en.routingBoardEmpty)).toHaveLength(3)
    expect(screen.queryByRole('button', { name: /rank/ })).toBeNull()
  })

  it('disables every node and add action while the draft is read-only', () => {
    renderBoard(makeState({ writable: false }))
    const buttons = screen.getAllByRole('button')
    expect(buttons.length).toBeGreaterThan(0)
    for (const button of buttons) expect(button.disabled).toBe(true)
  })
})
