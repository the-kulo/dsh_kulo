/** Synthetic gateway dataset shared by the eval script and its regression spec. */

import { rankModelProfiles, type ModelProfile } from '../src/index.ts'

/** Gateway data-boundary zone (mirrors `@deepseek-ai/dsh-model-gateway`). */
export type GatewayZone = 'workspace' | 'quick-qa' | 'secure'

/** One model's six dimensions, as a user would fill them on the gateway page. */
export const PROFILES: readonly ModelProfile[] = [
  { provider: 'deepseek', model: 'deepseek-v4-pro', level: 5, cost: 'high', speed: 'slow', contextWindow: 262144, inputModalities: ['text'], natures: ['code', 'test', 'research', 'discussion'] },
  { provider: 'openai', model: 'gpt-5.3-codex', level: 5, cost: 'high', speed: 'slow', contextWindow: 400000, inputModalities: ['text'], natures: ['code', 'test'] },
  { provider: 'moonshot', model: 'kimi-k2', level: 4, cost: 'standard', speed: 'balanced', contextWindow: 200000, inputModalities: ['text', 'image'], natures: ['code', 'research', 'simple'] },
  { provider: 'zhipu', model: 'glm-5', level: 4, cost: 'standard', speed: 'balanced', contextWindow: 128000, inputModalities: ['text', 'image'], natures: ['code', 'research', 'discussion', 'sensitive'] },
  { provider: 'deepseek', model: 'deepseek-v4-flash', level: 3, cost: 'low', speed: 'fast', contextWindow: 262144, inputModalities: ['text'], natures: ['simple', 'code', 'discussion'] },
  { provider: 'local', model: 'LKL-GLM-5.2-FP8', level: 2, cost: 'free', speed: 'fast', contextWindow: 128000, inputModalities: ['text'], natures: ['sensitive', 'simple'] },
]

/** Zone routing tables a deployment might enter. */
export const ROUTING: Readonly<Record<GatewayZone, readonly { provider: string, model: string }[]>> = {
  workspace: [
    { provider: 'deepseek', model: 'deepseek-v4-flash' },
    { provider: 'deepseek', model: 'deepseek-v4-pro' },
    { provider: 'moonshot', model: 'kimi-k2' },
    { provider: 'zhipu', model: 'glm-5' },
    { provider: 'openai', model: 'gpt-5.3-codex' },
  ],
  'quick-qa': [
    { provider: 'deepseek', model: 'deepseek-v4-flash' },
    { provider: 'moonshot', model: 'kimi-k2' },
  ],
  secure: [
    { provider: 'local', model: 'LKL-GLM-5.2-FP8' },
    { provider: 'zhipu', model: 'glm-5' },
  ],
}

/** Deployment-declared local models; the secure zone fails over only within them. */
export const LOCAL_MODELS: readonly string[] = ['LKL-GLM-5.2-FP8']

function profileOf(route: { provider: string, model: string }): ModelProfile {
  const profile = PROFILES.find(candidate => candidate.provider === route.provider && candidate.model === route.model)
  if (profile === undefined) throw new Error(`dataset missing ${route.provider}/${route.model}`)
  return profile
}

/**
 * The runtime chain for one zone: dedupe by provider/model, keep only local
 * models in the secure zone, then rank by the six dimensions.
 * @param zone - data boundary whose chain is resolved.
 * @returns distinct routes in ranking order.
 */
export function failoverChain(zone: GatewayZone): readonly ModelProfile[] {
  const seen = new Set<string>()
  const routes = ROUTING[zone].filter(route => {
    const key = `${route.provider} ${route.model}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const eligible = zone === 'secure'
    ? routes.filter(route => LOCAL_MODELS.includes(route.model))
    : routes
  return rankModelProfiles(eligible.map(profileOf))
}
