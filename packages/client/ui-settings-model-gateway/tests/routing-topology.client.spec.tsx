// @vitest-environment jsdom
/** Routing topology canvas: one request node, three zones, shared route nodes. */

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

/** Table order is deliberately not ranking order, so the canvas must re-rank. */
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

function renderBoard(state = makeState(), disabled = false) {
  const onEdit = vi.fn()
  const onAdd = vi.fn()
  render(<RoutingTopology state={state} t={t} disabled={disabled} onEdit={onEdit} onAdd={onAdd} />)
  return { onEdit, onAdd }
}

/** Accessible name the canvas gives one route node. */
function nodeName(model: string, ranks: string): string {
  return t('routeNodeLabel', { model, provider: 'lakala', ranks })
}

afterEach(cleanup)

describe('RoutingTopology', () => {
  it('draws one request node and the three zones with their route counts', () => {
    renderBoard()
    expect(screen.getByText(en.topologySource)).toBeTruthy()
    expect(screen.getByText(en.zoneQuickQa)).toBeTruthy()
    expect(screen.getByText(en.zoneWorkspace)).toBeTruthy()
    expect(screen.getByText(en.zoneSecure)).toBeTruthy()
    expect(screen.getAllByText('2')).toHaveLength(2)
    expect(screen.getByText('1')).toBeTruthy()
  })

  it('gives every route node a per-zone rank line', () => {
    renderBoard()
    // deepseek-v4-pro ranks first in both quick-qa and workspace.
    const pro = t('routeZoneRank', { rank: 1, zone: en.zoneQuickQa })
      + ', ' + t('routeZoneRank', { rank: 1, zone: en.zoneWorkspace })
    expect(screen.getByRole('button', { name: nodeName('deepseek-v4-pro', pro) })).toBeTruthy()
    // k3 is quick-qa's second hop and the secure zone's only route.
    const k3 = t('routeZoneRank', { rank: 2, zone: en.zoneQuickQa })
      + ', ' + t('routeZoneRank', { rank: 1, zone: en.zoneSecure })
    expect(screen.getByRole('button', { name: nodeName('k3', k3) })).toBeTruthy()
    // The flash route belongs to one zone only.
    const flash = t('routeZoneRank', { rank: 2, zone: en.zoneWorkspace })
    expect(screen.getByRole('button', { name: nodeName('deepseek-v4-flash', flash) })).toBeTruthy()
  })

  it('edits a single-zone route directly and a shared route through its zone picker', () => {
    const { onEdit } = renderBoard()
    fireEvent.click(screen.getByRole('button', { name: nodeName('deepseek-v4-flash', t('routeZoneRank', { rank: 2, zone: en.zoneWorkspace })) }))
    expect(onEdit).toHaveBeenCalledWith(0)

    fireEvent.click(screen.getByRole('button', { name: nodeName('k3', t('routeZoneRank', { rank: 2, zone: en.zoneQuickQa }) + ', ' + t('routeZoneRank', { rank: 1, zone: en.zoneSecure })) }))
    const menu = screen.getByRole('menu')
    fireEvent.click(within(menu).getByText(t('routeZoneRank', { rank: 1, zone: en.zoneSecure })))
    expect(onEdit).toHaveBeenCalledWith(4)
  })

  it('adds a route to the zone whose node owns the action', () => {
    const { onAdd } = renderBoard()
    const adds = screen.getAllByRole('button', { name: en.routingAdd })
    expect(adds).toHaveLength(3)
    fireEvent.click(adds[0]!)
    expect(onAdd).toHaveBeenCalledWith('quick-qa')
    fireEvent.click(adds[2]!)
    expect(onAdd).toHaveBeenCalledWith('secure')
  })

  it('says when there are no routes yet', () => {
    renderBoard(makeState({ routing: [] }))
    expect(screen.getByText(en.routingBoardEmpty)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /·/ })).toBeNull()
  })

  it('disables every route and add action while the draft is read-only', () => {
    renderBoard(makeState({ writable: false }), true)
    // View actions (zoom, fit, reset) stay live; editing does not.
    const editing = [
      ...screen.getAllByRole('button', { name: /·/ }),
      ...screen.getAllByRole('button', { name: en.routingAdd }),
    ]
    expect(editing.length).toBeGreaterThan(0)
    for (const button of editing) expect(button.disabled).toBe(true)
  })
})
