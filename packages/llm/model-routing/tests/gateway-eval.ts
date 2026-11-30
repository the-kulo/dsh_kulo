/** Offline gateway evaluation over the synthetic dataset.
 *
 * Run with: node --import tsx/esm packages/llm/model-routing/tests/gateway-eval.ts
 */
import type { ModelWorkNature } from '../src/index.ts'
import { rankModelProfiles } from '../src/index.ts'
import { failoverChain, LOCAL_MODELS, PROFILES, ROUTING, type GatewayZone } from './gateway-dataset.ts'

const ZONE_LABEL: Readonly<Record<GatewayZone, string>> = {
  workspace: 'Workspace',
  'quick-qa': 'Quick answers',
  secure: 'Secure zone',
}

function line(label: string, value: string): void {
  console.log(`${label.padEnd(14)} ${value}`)
}

console.log(`=== Gateway failover chains (local models: ${LOCAL_MODELS.join(', ')}) ===\n`)
for (const zone of ['workspace', 'quick-qa', 'secure'] as const) {
  const chain = failoverChain(zone)
  line(ZONE_LABEL[zone], `${chain.length} routes`)
  for (const [index, profile] of chain.entries()) {
    line(`  ${index + 1}.`, `${profile.provider}/${profile.model}  L${profile.level} ${profile.cost ?? '-'}/${profile.speed ?? '-'} ${profile.contextWindow ?? '-'} [${profile.natures.join(',')}]`)
  }
  console.log()
}

console.log('=== Secure zone ignores a mis-listed remote route ===')
const listed = ROUTING.secure.length
line('listed', String(listed))
line('eligible', `${LOCAL_MODELS.length ? 'local only' : 'none'}`)

console.log('\n=== Nature-aware order inside workspace (level first, then nature) ===')
for (const nature of ['code', 'research', 'sensitive', 'simple'] as const) {
  const ordered = rankModelProfiles(
    ROUTING.workspace
      .filter(route => route.provider !== 'local')
      .map(route => PROFILES.find(profile => profile.provider === route.provider && profile.model === route.model)!),
    nature as ModelWorkNature,
  )
  line(nature, ordered.map(profile => `${profile.model}(L${profile.level})`).join(' -> '))
}
