/**
 * 即梦 generation model selection for one delegation.
 *
 * The delegated child reaches 即梦 through the local CLI Skill, which honors a
 * user-named model over its own defaults. This module resolves the id a
 * delegation named against the live catalog and builds the model-visible
 * directive that carries the canonical id into the child's task, so a wrong id
 * fails at delegation instead of halfway through the child's work.
 *
 * @module @deepseek-ai/dsh-tool-subagent/dreamina-model
 */

// Type-only: names the optional `dreaminaAccount` service this module looks up.
import type { DreaminaModelResolution } from '@deepseek-ai/dsh-dreamina-account/types'

/** The catalog lookup this module needs from the 即梦 account service. */
export interface DreaminaModelServiceProvider {
  resolveModel(id: string): Promise<DreaminaModelResolution>
}

/** The one service lookup this module needs; a Cordis `Context` satisfies it. */
export interface DreaminaModelContext {
  get(name: 'dreaminaAccount'): DreaminaModelServiceProvider | undefined
}

/**
 * Resolve the 即梦 generation model a delegation named against the live catalog.
 * @param runtimeCtx - Tool composition whose optional `dreaminaAccount` service owns the CLI.
 * @param id - Model-supplied `dreamina_model` value.
 * @returns the canonical model id, or undefined when the delegation named none.
 * @throws when the service is absent, the catalog is unreadable, or the id is unknown.
 */
export async function resolveDreaminaModel(runtimeCtx: DreaminaModelContext, id: unknown): Promise<string | undefined> {
  if (id === undefined) return undefined
  if (typeof id !== 'string' || id.length === 0) throw new Error('dreamina_model must be a non-empty model id')
  const dreamina = runtimeCtx.get('dreaminaAccount')
  if (dreamina === undefined) throw new Error('dreamina_model requires the dreamina-account service')
  const resolution = await dreamina.resolveModel(id)
  if (resolution.status === 'resolved') return resolution.model.model
  if (resolution.status === 'unknown') throw new Error(`dreamina_model "${id}" is not in the 即梦 catalog`)
  const detail = resolution.message === null ? '' : `: ${resolution.message}`
  throw new Error(`dreamina_model could not be validated (${resolution.reason})${detail}`)
}

/**
 * Build the model-visible directive that carries a resolved 即梦 model into the
 * child's task. The tag is the contract the 即梦 Skill reads.
 * @param model - canonical 即梦 model id.
 * @returns the directive text appended to the delegated prompt.
 */
export function dreaminaDelegationDirective(model: string): string {
  return `<dreamina-delegation>本次即梦创作指定使用模型：${model}。若与用户明确要求冲突，以用户要求为准。</dreamina-delegation>`
}
