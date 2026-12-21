/** `/discussion` command: start a moderated multi-model room from a topic. */
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands'
import type { LlmRuntime } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { CreateDiscussionRoomRequest, DiscussionModeratorRequest, DiscussionParticipantRequest } from './types.ts'

/** One provider/model route picked for the room. */
interface Route {
  readonly provider: string
  readonly model: string
}

const DEFAULT_ROLE = 'Contribute independent analysis and evidence'

/** Participant roles, cycled across the picked routes. */
const ROLES = [
  'Argue for the proposal with concrete reasons',
  'Examine risks, counterexamples, and alternatives',
  DEFAULT_ROLE,
]

/** Room creation handle supplied by the discussion-room service. */
type CreateRoom = (
  agent: Agent,
  request: CreateDiscussionRoomRequest,
  signal: AbortSignal,
) => Promise<unknown>

/**
 * Pick up to `count` distinct provider routes from the live model directory.
 * @param llm - live LLM directory.
 * @param count - maximum routes.
 * @returns routes in directory order.
 */
async function pickRoutes(llm: LlmRuntime, count: number): Promise<readonly Route[]> {
  const routes: Route[] = []
  for (const provider of llm.listProviders()) {
    const models = await llm.listModels(provider.id)
    const model = models[0]?.id
    if (model !== undefined) routes.push({ provider: provider.id, model })
    if (routes.length >= count) break
  }
  return routes
}

/**
 * Register the `/discussion` command. The topic is free-form input; the room
 * uses the first picked routes as participants and the last as the moderator,
 * so the panel stays a different model from every contributor.
 * @param ctx - plugin context that may carry the command registry and LLM.
 * @param create - discussion-room creation handle.
 */
export function registerDiscussionCommand(ctx: Context, create: CreateRoom): void {
  ctx.inject(['commands', 'llm'], (inner) => {
    inner.effect(() => inner.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-experimental-discussion-room'),
      name: 'discussion',
      description: 'Start a moderated multi-model discussion',
      input: { hint: '<topic>' },
      handler: async ({ agent, rawInput, signal }) => {
        const topic = rawInput.trim()
        if (topic === '') return { kind: 'error', text: 'Provide a topic: /discussion <topic>' }
        const routes = await pickRoutes(inner.llm, 4)
        if (routes.length < 2) {
          return { kind: 'error', text: `A discussion needs at least two models; only ${routes.length} are available.` }
        }
        const participants: DiscussionParticipantRequest[] = routes.slice(0, -1).map((route, index) => ({
          name: `Participant ${index + 1}`,
          role: ROLES[index % ROLES.length] ?? DEFAULT_ROLE,
          provider: route.provider,
          model: route.model,
        }))
        const last = routes[routes.length - 1]!
        const moderator: DiscussionModeratorRequest = {
          name: 'Moderator',
          provider: last.provider,
          model: last.model,
        }
        await create(agent, { topic, participants, moderator, roundLimit: 3, tokenLimit: 32_768 }, signal)
        return { kind: 'success', text: `Discussion started: ${topic}` }
      },
    }), 'discussion-room: command')
  })
}
