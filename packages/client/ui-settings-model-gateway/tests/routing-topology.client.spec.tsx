// @vitest-environment jsdom
/** Routing topology canvas: one request node, two zones, shared route nodes. */

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RoutingTopology } from '../src/client/RoutingTopology.tsx'
import type { ModelGatewayCardState, GatewayModelProfile, GatewayPool, GatewayRouteEntry } from '../src/client/model-gateway-card-controller.ts'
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
    pools: [],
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
  it('draws one request node and the two zones with their route counts', () => {
    renderBoard()
    expect(screen.getByText(en.topologySource)).toBeTruthy()
    expect(screen.getByText(en.zoneQuickQa)).toBeTruthy()
    expect(screen.getByText(en.zoneWorkspace)).toBeTruthy()
    expect(screen.getAllByText('2')).toHaveLength(2)
  })

  it('gives every route node a per-zone rank line', () => {
    renderBoard()
    // deepseek-v4-pro ranks first in both quick-qa and workspace.
    const pro = t('routeZoneRank', { rank: 1, zone: en.zoneQuickQa })
      + ', ' + t('routeZoneRank', { rank: 1, zone: en.zoneWorkspace })
    expect(screen.getByRole('button', { name: nodeName('deepseek-v4-pro', pro) })).toBeTruthy()
    // k3 is quick-qa's second hop.
    const k3 = t('routeZoneRank', { rank: 2, zone: en.zoneQuickQa })
    expect(screen.getByRole('button', { name: nodeName('k3', k3) })).toBeTruthy()
    // The flash route belongs to one zone only.
    const flash = t('routeZoneRank', { rank: 2, zone: en.zoneWorkspace })
    expect(screen.getByRole('button', { name: nodeName('deepseek-v4-flash', flash) })).toBeTruthy()
  })

  it('edits a single-zone route directly and a shared route through its zone picker', () => {
    const { onEdit } = renderBoard()
    fireEvent.click(screen.getByRole('button', { name: nodeName('deepseek-v4-flash', t('routeZoneRank', { rank: 2, zone: en.zoneWorkspace })) }))
    expect(onEdit).toHaveBeenCalledWith(0)

    fireEvent.click(screen.getByRole('button', { name: nodeName('deepseek-v4-pro', t('routeZoneRank', { rank: 1, zone: en.zoneQuickQa }) + ', ' + t('routeZoneRank', { rank: 1, zone: en.zoneWorkspace })) }))
    const menu = screen.getByRole('menu')
    fireEvent.click(within(menu).getByText(t('routeZoneRank', { rank: 1, zone: en.zoneWorkspace })))
    expect(onEdit).toHaveBeenCalledWith(1)
  })

  it('adds a route to the zone whose node owns the action', () => {
    const { onAdd } = renderBoard()
    const adds = screen.getAllByRole('button', { name: en.routingAdd })
    expect(adds).toHaveLength(2)
    fireEvent.click(adds[0]!)
    expect(onAdd).toHaveBeenCalledWith('quick-qa')
    fireEvent.click(adds[1]!)
    expect(onAdd).toHaveBeenCalledWith('workspace')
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
    for (const button of editing) expect(button.hasAttribute('disabled')).toBe(true)
  })

  it('badges routes whose model belongs to a pool and legends the pool table', () => {
    const pools: readonly GatewayPool[] = [
      {
        id: 'lkl-internal',
        name: 'LKL 内部',
        models: ['deepseek-v4-pro'],
        prefixes: [],
        sticky: true,
        dailyQuota: 200_000_000,
      },
      {
        id: 'tc-kimi',
        name: 'TC-Kimi',
        models: [],
        prefixes: ['TC-'],
        sticky: false,
      },
    ]
    renderBoard(makeState({ pools }))
    // The pro route claims the sticky pool; the chip and the legend both name it.
    expect(screen.getAllByText('LKL 内部').length).toBeGreaterThanOrEqual(2)
    // The sticky marker and the daily quota show in the legend.
    expect(screen.getByText(en.poolStickyBadge)).toBeTruthy()
    expect(screen.getByText(en.poolQuotaPerDay.replace('{tokens}', new Intl.NumberFormat().format(200_000_000)))).toBeTruthy()
    // A pool without a route match appears in the legend only, without a sticky marker.
    expect(screen.getAllByText('TC-Kimi')).toHaveLength(1)
    // Routes outside every pool carry no chip: only the pro node is badged once.
    expect(screen.getAllByText('LKL 内部')).toHaveLength(2)
  })
})
