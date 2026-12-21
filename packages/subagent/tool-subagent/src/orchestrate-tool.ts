/**
 * Model-facing orchestrate tool: system-decided split, pool-aware dispatch. A sticky
 * gateway pool on the parent route confines every child to that route.
 */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { parentAgentOptionsForDelegation } from '@deepseek-ai/dsh-subagent'
import type { SubagentOrchestrationService } from './orchestration-service.ts'
import { stickyParentPool } from './sticky-pool.ts'

/** Config for the orchestrate tool. */
export interface Config {
  /** Registered `ctx.subagents` provider used for the fan-out children. */
  readonly provider: string
  /** Model-facing tool name (default `orchestrate`). */
  readonly toolName?: string
}

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kind: { type: 'string', required: true, enum: ['single', 'fan-out'] },
    children: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          childId: { type: 'string', required: true },
          provider: { type: 'string', required: true },
          model: { type: 'string', required: true },
          pool: { type: 'string', required: true },
        },
      },
    },
  },
} as const

/**
 * Register the orchestrate tool in one agent scope. The tool derives the work
 * nature and structural signals, lets the planner decide the split, and starts
 * one child per assignment on the assigned route.
 * @param ctx - agent-scoped context carrying tools, subagents, and the planner.
 * @param orchestration - the mounted orchestration service.
 * @param config - provider and tool name.
 * @returns the registration disposer.
 */
export function registerOrchestrateTool(
  ctx: Context,
  orchestration: SubagentOrchestrationService,
  config: Config,
): () => void {
  const toolName = config.toolName ?? 'orchestrate'
  return ctx.tools.register(defineTool({
    name: toolName,
    description:
      'Decide and start a fan-out for a multi-module task: the system picks whether to split, how many children, '
      + 'and which model pool serves each work nature, then starts them in parallel. '
      + 'Use it for independent modules, test suites, or research; a single module is done directly.',
    parameters: {
      description: { type: 'string', required: true, description: 'A short (3-5 word) description of the work.' },
      prompt: { type: 'string', required: true, description: 'The complete task for the children.' },
      files: {
        type: 'array',
        items: { type: 'string' },
        description: 'Workspace-relative files the task touches; omit when unknown.',
      },
      verifiable: {
        type: 'boolean',
        description: 'Whether tests or a build can verify the result; omit when unknown.',
      },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{
        type: 'text',
        text: value.kind === 'fan-out'
          ? `started ${value.children.length} children`
          : 'no split: do the work directly',
      }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const agent: Agent | undefined = exec.agent
      if (agent === undefined) throw new Error(`${toolName} requires a calling agent`)
      // A sticky gateway pool on the parent route confines every fan-out child
      // to that route; the planner's split still decides how many children run.
      const parentOptions = parentAgentOptionsForDelegation(agent)
      const boundPool = stickyParentPool(ctx, parentOptions)
      const boundParentModel = boundPool === undefined ? undefined : parentOptions.model
      const plan = orchestration.planTask(
        agent.session,
        { description: args.description, prompt: args.prompt },
        { files: args.files ?? [], verifiable: args.verifiable ?? false },
      )
      if (plan.kind !== 'fan-out') return { kind: 'single' as const, children: [] }
      const prompt: ContentBlock[] = [{ type: 'text', text: args.prompt }]
      const children = await Promise.all(plan.assignments.map(async (assignment) => {
        const route = boundParentModel === undefined
          ? assignment.route
          : { provider: parentOptions.provider ?? assignment.route.provider, model: boundParentModel }
        const started = await ctx.subagents.startActivation({
          provider: config.provider,
          label: args.description,
          prompt,
          parent: agent,
          agentOptions: { provider: route.provider, model: route.model },
          delivery: 'parent',
          signal: exec.signal,
        })
        return {
          childId: started.childId,
          provider: route.provider,
          model: route.model,
          pool: assignment.pool,
        }
      }))
      return { kind: 'fan-out' as const, children }
    },
  }))
}
