/**
 * Real-UI assembly closure. The whole layout tree hangs from the built-in
 * `root` slot, which is the only ctx-level slot render in the application.
 */
import { createElement, useSyncExternalStore, type ReactNode } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { SlotRegistry } from './registry.ts'

/** Inputs available after the UI renderer's inject set activates. */
export interface AssemblyDeps {
  /** Client context carrying the renderer-owned Slot registry. */
  ctx: Context
}

/**
 * Build the assembled application factory.
 * @param deps - Active UI-renderer dependencies.
 * @returns Factory producing the application React tree.
 */
export function buildRenderApp(deps: AssemblyDeps): () => ReactNode {
  const { ctx } = deps
  return () => {
    const slots = ctx.get('slots')
    if (slots === undefined) throw new Error('ui-renderer: slot registry service is unavailable')
    return createElement(ApplicationRoot, { slots })
  }
}

/**
 * Subscribes the shell to 'root' and renders through the registry while a root entry exists.
 * A temporary absence during plugin reload skips the registry's never-registered guard and
 * renders nothing instead, so the surrounding React root survives to mount the next entry.
 */
function ApplicationRoot({ slots }: { readonly slots: SlotRegistry }): ReactNode {
  useSyncExternalStore(
    listener => slots.subscribe('root', listener),
    () => slots.getVersion('root'),
  )
  if (slots.entries('root').length === 0) return null
  return slots.renderSlot('root', {})
}
