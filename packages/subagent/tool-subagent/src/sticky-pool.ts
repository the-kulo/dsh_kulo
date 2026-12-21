/** Sticky gateway pool binding consulted before a child route is selected. */

import type { Context } from '@deepseek-ai/cordis'
import type { AgentOptions } from '@deepseek-ai/dsh-agent'
import { resolveModelPool } from '@deepseek-ai/dsh-model-gateway'
import type { ModelGatewayPool, ModelGatewaySettings } from '@deepseek-ai/dsh-model-gateway'

/**
 * Resolve the sticky model gateway pool that binds one parent route. The
 * gateway settings service is optional: an unmounted service, a disabled
 * gateway, an empty pool table, a non-sticky claim, or a parent route the
 * table does not claim all bind nothing.
 * @param ctx - context reading the optional `modelGatewaySettings` service.
 * @param parentOptions - the parent agent's current route options.
 * @returns the sticky pool claiming the parent's model, or undefined when the
 *   parent route stays unbound.
 */
export function stickyParentPool(ctx: Context, parentOptions: AgentOptions): ModelGatewayPool | undefined {
  if (parentOptions.model === undefined) return undefined
  const gateway = ctx.get('modelGatewaySettings') as { current(): ModelGatewaySettings } | undefined
  if (gateway === undefined) return undefined
  const settings = gateway.current()
  if (!settings.enabled || settings.pools.length === 0) return undefined
  const pool = resolveModelPool(settings.pools, parentOptions.model)
  return pool !== undefined && pool.sticky ? pool : undefined
}
