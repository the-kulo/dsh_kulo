/**
 * Model-facing Session Chain tools: create a chain of child tasks, decide on a
 * blocked chain, read chain state, and abort a chain.
 *
 * @module @deepseek-ai/dsh-tool-session-chain
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type { InferValue } from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { ChainAdvance, ChainDecision } from '@deepseek-ai/dsh-session-chain'

/** Cordis plugin name. */
export const name = 'tool-session-chain'

/** Services required by the chain tool plugin. */
export const inject = ['tools', 'sessionChains']

/** The chain tool plugin takes no configuration. */
export type Config = Record<never, never>

/** Loader schema for the chain tool plugin. */
export const Config: z<Config> = z.object({})

const TASK_VIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    prompt: { type: 'string', required: true },
    dependsOn: { type: 'array', required: true, items: { type: 'string' } },
    status: {
      type: 'string',
      required: true,
      enum: ['pending', 'running', 'retrying', 'succeeded', 'failed', 'skipped'],
    },
    attempt: { type: 'number', required: true },
    maxRetries: { type: 'number', required: true },
    advance: { type: 'string', required: true, enum: ['auto', 'ask'] },
    childSessionId: { type: 'string' },
    result: {
      type: 'object',
      additionalProperties: false,
      properties: { summary: { type: 'string', required: true } },
    },
    failure: {
      type: 'object',
      additionalProperties: false,
      properties: {
        stopReason: { type: 'string', required: true },
        diagnostic: { type: 'string' },
      },
    },
    skipReason: { type: 'string' },
  },
} as const

const CHAIN_VIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    chainId: { type: 'string', required: true },
    title: { type: 'string', required: true },
    status: { type: 'string', required: true, enum: ['active', 'blocked', 'completed', 'aborted'] },
    tasks: { type: 'array', required: true, items: TASK_VIEW_SCHEMA },
    maxRetries: { type: 'number', required: true },
    createdAt: { type: 'number', required: true },
    updatedAt: { type: 'number', required: true },
    notice: { type: 'string' },
  },
} as const

/** One chain as the model sees it. */
type ChainViewValue = InferValue<typeof CHAIN_VIEW_SCHEMA>

/** Declare the chain output schema with compact model-facing text. */
function chainOutput(): {
  schema: typeof CHAIN_VIEW_SCHEMA
  render: (args: unknown, value: ChainViewValue) => ContentBlock[]
} {
  return {
    schema: CHAIN_VIEW_SCHEMA,
    render: (_args: unknown, value: ChainViewValue) => renderChain(value),
  }
}

/** Narrow a model-supplied advancement value. */
function advanceOf(value: string | undefined): ChainAdvance | undefined {
  return value === 'auto' || value === 'ask' ? value : undefined
}

/** Narrow a model-supplied decision value. */
function decisionOf(value: string): ChainDecision {
  switch (value) {
    case 'advance':
    case 'retry':
    case 'skip':
    case 'stop':
      return value
    default:
      throw new ToolArgsError([`decision must be one of advance, retry, skip, stop; received "${value}"`])
  }
}

/** Render one chain view as a short model-facing text result. */
function renderChain(value: ChainViewValue): ContentBlock[] {
  const counts = new Map<string, number>()
  for (const task of value.tasks) counts.set(task.status, (counts.get(task.status) ?? 0) + 1)
  const summary = [...counts].map(([status, count]) => `${status} ${count}`).join(', ')
  const notice = value.notice === undefined ? '' : ` ${value.notice}`
  return [{ type: 'text', text: `chain ${value.chainId} (${value.title}) is ${value.status}: ${summary}.${notice}` }]
}

/**
 * Register the chain tools in one agent scope.
 * @param ctx - agent-scoped context carrying the tool registry and chain service.
 */
export function apply(ctx: Context): void {
  const chains = ctx.sessionChains

  ctx.tools.register(defineTool({
    name: 'chain_create',
    description:
      'Create a chain of child tasks that each run in their own task session and advance automatically. '
      + 'Use it when one objective needs several dependent steps, for example levels 8 then 9 then 10 of the same challenge. '
      + 'Tasks without dependsOn start together. A task prompt may contain {{handoff}} to receive the summaries of its dependencies. '
      + 'A successful task advances its dependents without waking you; a task that fails after its retries blocks the chain and wakes you once.',
    parameters: {
      title: { type: 'string', required: true, description: 'Short objective for the whole chain.' },
      tasks: {
        type: 'array',
        required: true,
        description: 'Tasks to schedule. Give explicit ids when a task depends on another.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', description: 'Stable task id, unique in this chain. Defaults to task-<n>.' },
            prompt: { type: 'string', required: true, description: 'Complete task for the child session. {{handoff}} is replaced with dependency summaries.' },
            dependsOn: { type: 'array', items: { type: 'string' }, description: 'Task ids that must succeed or be skipped first.' },
            advance: { type: 'string', enum: ['auto', 'ask'], description: 'auto advances dependents silently; ask wakes you with the result.' },
            maxRetries: { type: 'number', description: 'Retries after the first attempt for this task.' },
          },
        },
      },
      maxRetries: { type: 'number', description: 'Retries after the first attempt for tasks without their own limit.' },
    },
    output: chainOutput(),
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new ToolContextUnavailableError('chain_create requires a calling agent')
      return await chains.create(agent, {
        title: args.title,
        tasks: args.tasks.map((task) => {
          const advance = advanceOf(task.advance)
          return {
            prompt: task.prompt,
            ...task.id === undefined ? {} : { id: task.id },
            ...task.dependsOn === undefined ? {} : { dependsOn: task.dependsOn },
            ...advance === undefined ? {} : { advance },
            ...task.maxRetries === undefined ? {} : { maxRetries: task.maxRetries },
          }
        }),
        ...args.maxRetries === undefined ? {} : { maxRetries: args.maxRetries },
      }, exec.signal)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'chain_next',
    description:
      'Apply one decision to a chain. Use advance after a task whose advance policy is ask finished, '
      + 'retry or skip after the chain blocked, and stop to abort it. Retry restarts the named failed task; '
      + 'skip marks it skipped so its dependents can run.',
    parameters: {
      chainId: { type: 'string', description: 'Chain id; omit for the newest chain needing a decision.' },
      decision: { type: 'string', required: true, enum: ['advance', 'retry', 'skip', 'stop'], description: 'Decision to apply.' },
      taskId: { type: 'string', description: 'Target task id for retry and skip.' },
      note: { type: 'string', description: 'Optional note recorded with the decision.' },
    },
    output: chainOutput(),
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new ToolContextUnavailableError('chain_next requires a calling agent')
      return await chains.decide(agent, {
        decision: decisionOf(args.decision),
        ...args.chainId === undefined ? {} : { chainId: args.chainId },
        ...args.taskId === undefined ? {} : { taskId: args.taskId },
        ...args.note === undefined ? {} : { note: args.note },
      }, exec.signal)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'chain_status',
    description:
      'Read the current chain and its task statuses. Use it when you need the exact state of a chain, '
      + 'such as after being woken by a blocked-chain signal.',
    parameters: {
      chainId: { type: 'string', description: 'Chain id; omit for the newest chain.' },
    },
    output: chainOutput(),
    execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new ToolContextUnavailableError('chain_status requires a calling agent')
      return Promise.resolve(chains.status(agent, args.chainId === undefined ? {} : { chainId: args.chainId }))
    },
  }))

  ctx.tools.register(defineTool({
    name: 'chain_abort',
    description: 'Abort a chain and stop its live child tasks. The chain keeps its history but accepts no new work.',
    parameters: {
      chainId: { type: 'string', description: 'Chain id; omit for the newest chain.' },
      reason: { type: 'string', description: 'Optional reason recorded with the abort.' },
    },
    output: chainOutput(),
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new ToolContextUnavailableError('chain_abort requires a calling agent')
      return await chains.abort(agent, {
        ...args.chainId === undefined ? {} : { chainId: args.chainId },
        ...args.reason === undefined ? {} : { reason: args.reason },
      })
    },
  }))
}
