/**
 * The fs-zones domain declaration: the durable set of directories a
 * secure-zone Session may touch beside its zone directory.
 * @module @deepseek-ai/dsh-fs-zones/src/spec
 */

import { z } from 'zod'
import { defineDomain } from '@deepseek-ai/dsh-storage-domain'

/**
 * Durable secure-zone state. `initialized` distinguishes a valid empty set
 * from one that has never been written, so a deployment's configured
 * `additionalSecureDirs` seed only the first run and the persisted set stays
 * authoritative afterwards. `additionalSecureDirs` is the registered order.
 */
export const fsZonesDomainState = z.object({
  initialized: z.boolean().default(false),
  additionalSecureDirs: z.array(z.string()).default([]),
})

/** Durable secure-zone state inferred from {@link fsZonesDomainState}. */
export type FsZonesDomainState = z.infer<typeof fsZonesDomainState>

/**
 * The fs-zones domain spec: one global singleton holding the added roots.
 * The service opens this through `ctx.storageDomain`.
 */
export const fsZonesDomainSpec = defineDomain({
  name: 'fs_zones',
  version: 1,
  global: {
    schema: fsZonesDomainState,
    initial: { initialized: false, additionalSecureDirs: [] },
  },
  tables: {},
})
