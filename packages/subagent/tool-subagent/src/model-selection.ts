/** Child LLM route selection for the subagent tool. */

import { brandString } from '@deepseek-ai/dsh-brand'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm/types'
import type { LlmRuntime } from '@deepseek-ai/dsh-llm'
import type { AgentOptions } from '@deepseek-ai/dsh-agent'
import { SubagentError } from '@deepseek-ai/dsh-subagent'
import { ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import {
  MODEL_WORK_NATURES,
  compareModelProfiles,
  isModelWorkNature,
} from '@deepseek-ai/dsh-model-routing'
import type {
  ModelCostTier,
  ModelProfile,
  ModelSpeedTier,
  ModelWorkNature,
} from '@deepseek-ai/dsh-model-routing'
import z from '@deepseek-ai/schemastery'

/** One exact child LLM route authorized by a user setting. */
export interface AllowedModelRoute {
  /** Registered LLM provider id. */
  readonly provider: string
  /** Provider-owned exact model id. */
  readonly model: string
}

/** Schema shared by the Host setting and its deployment base. */
export const AllowedModelRouteSchema: z<AllowedModelRoute> = z.object({
  provider: z.string().min(1).required(),
  model: z.string().min(1).required(),
})

/** Task kind that guides automatic child LLM assignment. */
export type TaskCategory = 'sensitive' | 'code' | 'reasoning' | 'simple'

export { MODEL_WORK_NATURES, isModelWorkNature }
export type { ModelCostTier, ModelProfile, ModelSpeedTier, ModelWorkNature }

const ModelWorkNatureSchema = z.union(MODEL_WORK_NATURES.map(nature => z.const(nature)))

const ModalitySchema = z.union([z.const('text' as const), z.const('image' as const)])

const LevelSchema = z.union([
  z.const(1 as const), z.const(2 as const), z.const(3 as const),
  z.const(4 as const), z.const(5 as const),
])

/**
 * One exact child route: the shared six-dimension profile plus the subagent-only
 * automatic-selection metadata (availability, explicit precedence, pool).
 */
export interface ModelCapabilityTag extends ModelProfile {
  /** Whether automatic routing may use this route; manual selection is unaffected. */
  readonly autoSelectable: boolean
  /** Explicit precedence among candidates sharing a specialty; higher wins, defaults to 0. */
  readonly priority?: number | undefined
  /**
   * Concurrency pool this route draws from. A fan-out spreads children across
   * distinct pools so one provider's rate limit cannot serialize the batch;
   * omission uses the provider id as the pool key.
   */
  readonly pool?: string | undefined
}

/** Schema for capability-tagged provider/model entries. */
export const ModelCapabilityTagSchema: z<ModelCapabilityTag> = z.object({
  provider: z.string().min(1).required(),
  model: z.string().min(1).required(),
  level: LevelSchema,
  natures: z.array(ModelWorkNatureSchema).default([]),
  inputModalities: z.array(ModalitySchema).default(['text' as const]),
  autoSelectable: z.boolean().default(true),
  // Declared metadata stays absent when omitted; a default would materialize a
  // preference the deployment never stated.
  priority: z.number().step(1).min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER) as z<number | undefined>,
  cost: z.union([
    z.const('free' as const), z.const('low' as const),
    z.const('standard' as const), z.const('high' as const),
  ]) as z<ModelCostTier | undefined>,
  speed: z.union([
    z.const('fast' as const), z.const('balanced' as const), z.const('slow' as const),
  ]) as z<ModelSpeedTier | undefined>,
  contextWindow: z.number().step(1).min(1) as z<number | undefined>,
  pool: z.string().min(1) as z<string | undefined>,
})

/** Exact routes and automatic-routing metadata the Host setting currently authorizes. */
export interface ModelSelectionPolicy {
  /** Exact provider/model routes authorized for explicit and automatic selection. */
  readonly routes: readonly AllowedModelRoute[]
  /** Whether automatic model assignment by task category is active. */
  readonly autoSelect: boolean
  /** Provider/model entries with capability tags that auto-selection resolves against. */
  readonly modelCapabilities: readonly ModelCapabilityTag[]
}

/**
 * Stable identity for one provider/model pair.
 * @param route - Exact provider/model route.
 * @returns Opaque key for equality checks.
 */
export function modelRouteKey(route: AllowedModelRoute): string {
  return `${route.provider}\0${route.model}`
}

/**
 * Reject malformed or duplicate route policy entries at a durable or configuration boundary.
 * @param routes - Candidate exact routes to validate.
 * @returns an assertion that the candidate is a validated exact-route array.
 * @throws {SubagentError} `INVALID_MODEL_SELECTION_SETTINGS` for malformed or repeated routes.
 */
export function assertAllowedModelRoutes(routes: unknown): asserts routes is readonly AllowedModelRoute[] {
  if (!Array.isArray(routes)) {
    throw new SubagentError('subagent model selection requires an array of routes', 'INVALID_MODEL_SELECTION_SETTINGS')
  }
  const seen = new Set<string>()
  const candidates: readonly unknown[] = routes
  for (const candidate of candidates) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)
      || !('provider' in candidate) || typeof candidate.provider !== 'string'
      || !('model' in candidate) || typeof candidate.model !== 'string'
      || candidate.provider.length === 0 || candidate.model.length === 0) {
      throw new SubagentError('subagent model selection requires non-empty provider and model ids', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    const route = { provider: candidate.provider, model: candidate.model }
    const key = modelRouteKey(route)
    if (seen.has(key)) {
      throw new SubagentError(`subagent model selection repeats route "${route.provider}/${route.model}"`, 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    seen.add(key)
  }
}

const MODEL_COST_TIERS: ReadonlySet<string> = new Set(['free', 'low', 'standard', 'high'])
const MODEL_SPEED_TIERS: ReadonlySet<string> = new Set(['fast', 'balanced', 'slow'])

/**
 * Reject malformed or duplicate automatic-routing metadata at a configuration boundary.
 * @param capabilities - Candidate specialty and availability entries to validate.
 * @returns an assertion that the candidate is a validated capability array.
 * @throws {SubagentError} `INVALID_MODEL_SELECTION_SETTINGS` for malformed or repeated entries.
 */
export function assertModelCapabilities(capabilities: unknown): asserts capabilities is readonly ModelCapabilityTag[] {
  if (!Array.isArray(capabilities)) {
    throw new SubagentError('subagent model selection requires an array of model capabilities', 'INVALID_MODEL_SELECTION_SETTINGS')
  }
  const seen = new Set<string>()
  const candidates: readonly unknown[] = capabilities
  for (const candidate of candidates) {
    const routes = [candidate]
    assertAllowedModelRoutes(routes)
    const [route] = routes
    if (!route) throw new Error('assertAllowedModelRoutes did not enforce non-empty routes')
    if (typeof candidate !== 'object' || candidate === null || !('natures' in candidate)
      || !Array.isArray(candidate.natures)
      || !candidate.natures.every(isModelWorkNature)
      || !('level' in candidate)
      || !('inputModalities' in candidate)
      || !('autoSelectable' in candidate) || typeof candidate.autoSelectable !== 'boolean') {
      throw new SubagentError('subagent model capabilities require declared work natures, an intelligence level, input modalities, and a boolean autoSelectable field', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    if (typeof candidate.level !== 'number'
      || !Number.isInteger(candidate.level) || candidate.level < 1 || candidate.level > 5) {
      throw new SubagentError('subagent model capabilities require level to be an integer from 1 to 5', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    if (!('inputModalities' in candidate) || !Array.isArray(candidate.inputModalities)
      || !candidate.inputModalities.every(modality => modality === 'text' || modality === 'image')) {
      throw new SubagentError('subagent model capabilities require inputModalities to be an array of "text" and "image"', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    if ('contextWindow' in candidate && candidate.contextWindow !== undefined
      && (typeof candidate.contextWindow !== 'number'
        || !Number.isInteger(candidate.contextWindow) || candidate.contextWindow <= 0)) {
      throw new SubagentError('subagent model capabilities require contextWindow to be a positive integer when declared', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    if ('priority' in candidate && candidate.priority !== undefined
      && (typeof candidate.priority !== 'number' || !Number.isSafeInteger(candidate.priority))) {
      throw new SubagentError('subagent model capabilities require priority to be a safe integer when declared', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    if ('cost' in candidate && candidate.cost !== undefined
      && (typeof candidate.cost !== 'string' || !MODEL_COST_TIERS.has(candidate.cost))) {
      throw new SubagentError('subagent model capabilities require cost to be free, low, standard, or high when declared', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    if ('speed' in candidate && candidate.speed !== undefined
      && (typeof candidate.speed !== 'string' || !MODEL_SPEED_TIERS.has(candidate.speed))) {
      throw new SubagentError('subagent model capabilities require speed to be fast, balanced, or slow when declared', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    if ('pool' in candidate && candidate.pool !== undefined
      && (typeof candidate.pool !== 'string' || candidate.pool.length === 0)) {
      throw new SubagentError('subagent model capabilities require pool to be a non-empty string when declared', 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    const key = modelRouteKey(route)
    if (seen.has(key)) {
      throw new SubagentError(`subagent model selection repeats capabilities for "${route.provider}/${route.model}"`, 'INVALID_MODEL_SELECTION_SETTINGS')
    }
    seen.add(key)
  }
}

/** Model-facing child LLM route fields. */
export interface DelegationModelRequest {
  readonly provider?: string
  readonly model?: string
  readonly reasoning_effort?: string
}

/**
 * Whether an optional string tool argument carries a value. Some models send
 * `""` for optional fields they leave unset.
 * @param value - Parsed argument value.
 * @returns Whether the value is present and non-empty.
 */
export function hasText(value: string | undefined): value is string {
  return value !== undefined && value !== ''
}

/**
 * Read model-facing route fields from tool arguments, treating an empty string as an omitted field.
 * @param args - Parsed tool arguments carrying the route fields.
 * @returns The non-empty route fields.
 */
export function delegationModelRequest(args: DelegationModelRequest): DelegationModelRequest {
  return {
    ...hasText(args.provider) ? { provider: args.provider } : {},
    ...hasText(args.model) ? { model: args.model } : {},
    ...hasText(args.reasoning_effort) ? { reasoning_effort: args.reasoning_effort } : {},
  }
}

/**
 * Whether a call explicitly selects any child LLM value.
 * @param request - Route fields read by {@link delegationModelRequest}.
 * @returns Whether at least one route or effort field is present.
 */
export function hasDelegationModelRequest(request: DelegationModelRequest): boolean {
  return request.provider !== undefined
    || request.model !== undefined
    || request.reasoning_effort !== undefined
}

/** Model-facing pointer to route discovery, appended to route-selection rejections. */
const ROUTE_DISCOVERY_HINT = ' Call `list_subagent_models`, if available, to see the routes you may select.'

/**
 * Validate explicit selection against the current Host setting and merge it over child defaults.
 * Explicit selection requires both provider and model; an omitted effort then
 * uses the selected model's default, even when the route is unchanged.
 * @param configured - Tool-instance child defaults.
 * @param request - Route fields read by {@link delegationModelRequest}.
 * @param enabled - Whether this tool instance permits model-facing selection.
 * @param policy - Current Host allowlist; omission permits only the current parent route.
 * @param parentOptions - Current parent route used when the Host setting is disabled or absent.
 * @returns Child Agent options, preserving omission when no layer contributes one.
 * @throws {SubagentError} `MODEL_SELECTION_DISABLED` when this tool instance
 *   forbids selection, or `MODEL_ROUTE_NOT_ALLOWED` when the allowlist excludes the route.
 * @throws {ToolArgsError} when `provider` and `model` are not supplied together.
 */
export function requestedAgentOptions(
  configured: AgentOptions | undefined,
  request: DelegationModelRequest,
  enabled: boolean,
  policy: ModelSelectionPolicy | undefined,
  parentOptions: AgentOptions,
): AgentOptions | undefined {
  if (!hasDelegationModelRequest(request)) return configured
  if (!enabled) {
    throw new SubagentError('child model selection is disabled for this tool instance', 'MODEL_SELECTION_DISABLED')
  }
  if (request.provider === undefined || request.model === undefined) {
    throw new ToolArgsError([(request.reasoning_effort === undefined
      ? 'child LLM `provider` and `model` must be supplied together.'
      : 'child LLM `reasoning_effort` requires both `provider` and `model`; supply both or omit all three fields.') + ROUTE_DISCOVERY_HINT])
  }

  assertAllowedModelSelection(policy, parentOptions, { provider: request.provider, model: request.model })
  return {
    ...configured,
    provider: request.provider,
    model: request.model,
    // Explicit undefined also clears compatible parent effort during child-option merging.
    reasoningEffort: request.reasoning_effort === undefined ? undefined : brandString<ReasoningEffortId>(request.reasoning_effort),
  }
}

/**
 * Enforce Host authorization for a complete, explicitly selected child route.
 * @param policy - Current Host allowlist; omission permits only the current parent route.
 * @param parentOptions - Current parent route used when the Host setting is disabled or absent.
 * @param route - Validated provider/model pair from the tool call.
 * @throws {SubagentError} `MODEL_ROUTE_NOT_ALLOWED` when the allowlist excludes the route.
 */
export function assertAllowedModelSelection(
  policy: ModelSelectionPolicy | undefined,
  parentOptions: AgentOptions,
  route: AllowedModelRoute,
): void {
  const { provider, model } = route
  const allowed = policy === undefined
    ? provider === parentOptions.provider && model === parentOptions.model
    : policy.routes.some(route => route.provider === provider && route.model === model)
  if (allowed) return
  throw new SubagentError(`child LLM route "${provider}/${model}" is not allowed by the current subagent model selection setting`
    + (policy === undefined
      ? '; while subagent model selection is disabled, explicit selection is limited to the parent route'
      : '')
    + '.' + ROUTE_DISCOVERY_HINT, 'MODEL_ROUTE_NOT_ALLOWED')
}

/**
 * Whether configured Agent options require route validation before delegation.
 * @param options - Tool-instance child defaults.
 * @returns Whether configured provider, model, or effort values must be resolved.
 */
export function hasConfiguredLlmSelection(options: AgentOptions | undefined): boolean {
  return options?.provider !== undefined
    || options?.model !== undefined
    || options?.reasoningEffort !== undefined
}

/**
 * Resolve an effective child route through its live adapter before the child is
 * created. The LLM runtime owns provider lookup, exact-model metadata, effort
 * validation, and adapter defaults.
 * @param llm - Live LLM runtime.
 * @param parentOptions - Current parent values whose compatible fields the child inherits.
 * @param requested - Per-child options after request/config merging.
 * @param signal - Tool-call cancellation signal.
 * @param inheritParentReasoningEffort - Whether an omitted effort may inherit from the parent route; false for explicit model selection.
 */
export async function preflightChildLlmRoute(
  llm: LlmRuntime,
  parentOptions: AgentOptions,
  requested: AgentOptions | undefined,
  signal: AbortSignal,
  inheritParentReasoningEffort = true,
): Promise<void> {
  const provider = requested?.provider ?? parentOptions.provider
  const model = requested?.model ?? parentOptions.model
  if (provider === undefined || model === undefined) {
    throw new ToolContextUnavailableError('cannot select child LLM values without an effective provider and model')
  }
  const routeChanged = provider !== parentOptions.provider || model !== parentOptions.model
  const reasoningEffort = requested?.reasoningEffort
    ?? (inheritParentReasoningEffort && !routeChanged ? parentOptions.reasoningEffort : undefined)
  await llm.resolveCallConfig({
    provider,
    model,
    ...reasoningEffort === undefined ? {} : { reasoningEffort },
  }, signal)
}

// Deployment-external facts: sensitive work must stay on this route, and
// automatic routing must skip one route while its endpoint returns 400;
// declared metadata cannot make either usable.
const SENSITIVE_MODEL = 'LKL-GLM-5.2-FP8'
const UNAVAILABLE_AUTO_MODEL = 'TC-gpt-5.3-codex'

/**
 * Automatic-routing precedence: explicit priority first (a human override),
 * then the shared profile order — intelligence level, work-nature match, speed,
 * price, then provider/model id.
 * @param left - Candidate capability entry.
 * @param right - Candidate capability entry.
 * @returns Negative when `left` ranks ahead of `right`.
 */
export function compareModelCapabilities(left: ModelCapabilityTag, right: ModelCapabilityTag): number {
  const priority = (right.priority ?? 0) - (left.priority ?? 0)
  if (priority !== 0) return priority
  return compareModelProfiles(left, right)
}

const SENSITIVE_PATTERN = new RegExp(
  '\\b(?:sensitive|secrets?|credentials?|api[- ]?keys?|tokens?|passwords?|authentication|authorization)\\b'
  + '|敏感|密钥|凭据|密码|令牌|认证|鉴权', 'iu')
const CODE_PATTERN = new RegExp(
  '\\b(?:code|coding|implement(?:ation)?|fix|debug|refactor|build|program|tests?|typescript|javascript|python|rust)\\b'
  + '|代码|编程|实现|修复|调试|重构|构建|测试', 'iu')
const REASONING_PATTERN = new RegExp(
  '\\b(?:analy[sz]e|analysis|reasoning|research|investigate|review|plan|design|evaluate|complex|architecture)\\b'
  + '|分析|推理|研究|调查|审查|评审|规划|设计|评估|复杂|架构', 'iu')

/**
 * Assign a task category from the subagent description and prompt.
 * Sensitive keywords take precedence over code, which takes precedence over reasoning.
 * @param description - Short task label supplied to the delegation tool.
 * @param prompt - Complete delegated task.
 * @returns The task category used for automatic routing.
 */
export function classifyTask(description: string, prompt: string): TaskCategory {
  const text = `${description} ${prompt}`
  if (SENSITIVE_PATTERN.test(text)) return 'sensitive'
  if (CODE_PATTERN.test(text)) return 'code'
  if (REASONING_PATTERN.test(text)) return 'reasoning'
  return 'simple'
}

/** Concurrency pool key that bounds one provider's parallel child activations. */
export type ModelPoolId = string

/** Available concurrent child slots per pool at one scheduling instant. */
export type ModelPoolHeadroom = ReadonlyMap<ModelPoolId, number>

/** One fan-out request: the work nature whose route is needed. */
export interface FanoutModelRequest {
  readonly nature: ModelWorkNature
}

/** One fan-out assignment: the exact route chosen for one request. */
export interface FanoutModelAssignment {
  /** Work nature the child serves. */
  readonly nature: ModelWorkNature
  readonly route: AllowedModelRoute
  /** Pool the route draws from; the caller tracks it against headroom. */
  readonly pool: ModelPoolId
  /** True when no candidate pool had headroom, so the assignment exceeds it. */
  readonly oversubscribed: boolean
}

/**
 * Resolve the concurrency pool of one capability-tagged route.
 * @param capability - Configured capability entry.
 * @returns The declared pool, or the provider id when undeclared.
 */
export function modelPoolOf(capability: ModelCapabilityTag): ModelPoolId {
  return capability.pool ?? capability.provider
}

/**
 * Resolve the concurrency pool of one exact route from configured capabilities.
 * @param capabilities - Configured capability metadata.
 * @param route - Exact provider/model route.
 * @returns The declared pool, or the provider id when the route is undeclared.
 */
export function modelPoolForRoute(capabilities: readonly ModelCapabilityTag[], route: AllowedModelRoute): ModelPoolId {
  const capability = capabilities.find(candidate => candidate.provider === route.provider && candidate.model === route.model)
  return capability?.pool ?? route.provider
}

/**
 * Map a task category onto the work nature its models must serve.
 * @param category - Task category from {@link classifyTask}.
 * @returns The work nature used to filter candidates.
 */
export function taskCategoryToNature(category: TaskCategory): ModelWorkNature {
  switch (category) {
    case 'sensitive': return 'sensitive'
    case 'code': return 'code'
    case 'reasoning': return 'research'
    case 'simple': return 'simple'
  }
}

/** How a delegation task was classified. */
export type TaskClassificationSource = 'router' | 'keywords'

/** One delegation task's work nature and the classifier that produced it. */
export interface TaskClassification {
  /** Work nature the child serves. */
  readonly nature: ModelWorkNature
  /** Coarser legacy category, retained for sessions recorded before the router. */
  readonly category: TaskCategory
  /** Which classifier produced the nature. */
  readonly source: TaskClassificationSource
}

/** Structural face of the model router service. */
export interface TaskClassifier {
  classify(text: string, signal?: AbortSignal): Promise<{ readonly nature: ModelWorkNature } | undefined>
}

/**
 * Map a work nature onto the coarser legacy task category. Router-derived
 * classifications carry both so a Session record keeps the field readers of
 * pre-router Sessions expect.
 * @param nature - Work nature.
 * @returns The closest legacy task category.
 */
export function natureToTaskCategory(nature: ModelWorkNature): TaskCategory {
  switch (nature) {
    case 'sensitive': return 'sensitive'
    case 'code': return 'code'
    case 'test': return 'code'
    case 'research': return 'reasoning'
    case 'discussion': return 'reasoning'
    case 'simple': return 'simple'
  }
}

/**
 * Classify one delegation task, preferring the local model router and falling
 * back to the keyword classifier when the router is disabled or unavailable.
 * @param router - Mounted router service, or undefined.
 * @param description - Short task label supplied to the delegation tool.
 * @param prompt - Complete delegated task.
 * @param signal - Caller cancellation.
 * @returns The work nature, legacy category, and which classifier produced them.
 */
export async function classifyDelegationTask(
  router: TaskClassifier | undefined,
  description: string,
  prompt: string,
  signal?: AbortSignal,
): Promise<TaskClassification> {
  const classified = await router?.classify(`${description} ${prompt}`, signal)
  if (classified !== undefined) {
    return { nature: classified.nature, category: natureToTaskCategory(classified.nature), source: 'router' }
  }
  const category = classifyTask(description, prompt)
  return { nature: taskCategoryToNature(category), category, source: 'keywords' }
}

/**
 * Allowed, auto-selectable routes, best first, regardless of work nature.
 * @param routes - Session-authorized routes.
 * @param capabilities - Configured work-nature and availability metadata.
 * @returns Sorted candidates.
 */
function eligibleCandidates(
  routes: readonly AllowedModelRoute[],
  capabilities: readonly ModelCapabilityTag[],
): readonly ModelCapabilityTag[] {
  const allowed = new Set(routes.map(modelRouteKey))
  return capabilities
    .filter(capability => capability.autoSelectable
      && capability.model !== UNAVAILABLE_AUTO_MODEL
      && allowed.has(modelRouteKey(capability)))
    .sort(compareModelCapabilities)
}

/**
 * Assign one child from a candidate list, preferring a pool with headroom.
 * @param candidates - Sorted candidates, at least one entry.
 * @param remaining - Mutable per-pool headroom shared across one fan-out.
 * @param nature - Work nature recorded on the assignment.
 * @returns The assignment.
 */
function assignOne(
  candidates: readonly ModelCapabilityTag[],
  remaining: Map<ModelPoolId, number>,
  nature: ModelWorkNature,
): FanoutModelAssignment {
  let chosen: ModelCapabilityTag | undefined
  let oversubscribed = false
  for (const candidate of candidates) {
    if ((remaining.get(modelPoolOf(candidate)) ?? 0) > 0) {
      chosen = candidate
      break
    }
  }
  if (chosen === undefined) {
    chosen = candidates[0]
    oversubscribed = true
  }
  if (chosen === undefined) throw new Error('no candidate to assign')
  const pool = modelPoolOf(chosen)
  remaining.set(pool, Math.max(0, (remaining.get(pool) ?? 0) - 1))
  return {
    nature,
    route: { provider: chosen.provider, model: chosen.model },
    pool,
    oversubscribed,
  }
}

/**
 * Allowed, auto-selectable candidates for one work nature, best first. The
 * sensitive nature accepts only {@link SENSITIVE_MODEL}; every other nature
 * requires a model whose declared natures include it.
 * @param nature - Work nature the child serves.
 * @param routes - Session-authorized routes.
 * @param capabilities - Configured work-nature and availability metadata.
 * @returns Sorted candidates, at least one entry.
 * @throws {SubagentError} `MODEL_UNAVAILABLE` when no authorized route satisfies the nature.
 */
function candidatesForNature(
  nature: ModelWorkNature,
  routes: readonly AllowedModelRoute[],
  capabilities: readonly ModelCapabilityTag[],
): readonly ModelCapabilityTag[] {
  const candidates = eligibleCandidates(routes, capabilities)
  if (nature === 'sensitive') {
    const sensitive = candidates.find(capability => capability.model === SENSITIVE_MODEL)
    if (sensitive === undefined) {
      throw new SubagentError(`sensitive subagent tasks require "${SENSITIVE_MODEL}" in the Session allowlist with auto-selection enabled`, 'MODEL_UNAVAILABLE')
    }
    return [sensitive]
  }
  const matched = candidates.filter(capability => capability.natures.includes(nature))
  if (matched.length === 0) {
    throw new SubagentError(`automatic routing requires an allowed auto-selectable model serving the "${nature}" work nature`, 'MODEL_UNAVAILABLE')
  }
  return matched
}

/**
 * Allowed, auto-selectable candidates for one task category, best first.
 * @param category - Task category from {@link classifyTask}.
 * @param routes - Session-authorized routes.
 * @param capabilities - Configured work-nature and availability metadata.
 * @returns Sorted candidates, at least one entry.
 * @throws {SubagentError} `MODEL_UNAVAILABLE` when no authorized route satisfies the category.
 */
function candidatesForCategory(
  category: TaskCategory,
  routes: readonly AllowedModelRoute[],
  capabilities: readonly ModelCapabilityTag[],
): readonly ModelCapabilityTag[] {
  return candidatesForNature(taskCategoryToNature(category), routes, capabilities)
}

/**
 * Select an allowed, auto-selectable route by task category.
 * @param category - Task category from {@link classifyTask}.
 * @param routes - Session-authorized routes.
 * @param capabilities - Configured specialty and availability metadata.
 * @returns The selected exact route.
 * @throws {SubagentError} `MODEL_UNAVAILABLE` when no authorized route satisfies the category.
 */
export function selectModelForTask(
  category: TaskCategory,
  routes: readonly AllowedModelRoute[],
  capabilities: readonly ModelCapabilityTag[],
): AllowedModelRoute {
  const [selected] = candidatesForCategory(category, routes, capabilities)
  if (selected === undefined) throw new Error('candidatesForCategory returned no candidate')
  return { provider: selected.provider, model: selected.model }
}

/**
 * Select an allowed, auto-selectable route by work nature.
 * @param nature - Work nature the child serves.
 * @param routes - Session-authorized routes.
 * @param capabilities - Configured work-nature and availability metadata.
 * @returns The selected exact route.
 * @throws {SubagentError} `MODEL_UNAVAILABLE` when no authorized route satisfies the nature.
 */
export function selectModelForNature(
  nature: ModelWorkNature,
  routes: readonly AllowedModelRoute[],
  capabilities: readonly ModelCapabilityTag[],
): AllowedModelRoute {
  const [selected] = candidatesForNature(nature, routes, capabilities)
  if (selected === undefined) throw new Error('candidatesForNature returned no candidate')
  return { provider: selected.provider, model: selected.model }
}

/**
 * Assign routes for a fan-out, spreading children across concurrency pools so
 * one provider's rate limit cannot serialize the whole batch. Each request
 * takes the best candidate whose pool still has headroom; when every candidate
 * pool is full it takes the overall best candidate and reports
 * `oversubscribed` instead of dropping the request.
 * @param requests - Work natures to route, in priority order.
 * @param routes - Session-authorized routes.
 * @param capabilities - Configured specialty, availability, and pool metadata.
 * @param headroom - Available concurrent slots per pool at this instant.
 * @returns One assignment per request, in request order.
 * @throws {SubagentError} `MODEL_UNAVAILABLE` when a request's nature has no authorized candidate.
 */
export function selectModelsForFanout(
  requests: readonly FanoutModelRequest[],
  routes: readonly AllowedModelRoute[],
  capabilities: readonly ModelCapabilityTag[],
  headroom: ModelPoolHeadroom,
): readonly FanoutModelAssignment[] {
  const remaining = new Map(headroom)
  return requests.map(request => assignOne(
    candidatesForNature(request.nature, routes, capabilities),
    remaining,
    request.nature,
  ))
}

/**
 * Assign routes for one work nature, spreading children across concurrency
 * pools. Only models serving `nature` are eligible.
 * @param nature - Work nature the children serve.
 * @param count - How many children to assign.
 * @param routes - Session-authorized routes.
 * @param capabilities - Configured work-nature, availability, and pool metadata.
 * @param headroom - Available concurrent slots per pool at this instant.
 * @returns One assignment per child, best pool-first.
 * @throws {SubagentError} `MODEL_UNAVAILABLE` when no allowed model serves the nature.
 */
export function selectModelsForNature(
  nature: ModelWorkNature,
  count: number,
  routes: readonly AllowedModelRoute[],
  capabilities: readonly ModelCapabilityTag[],
  headroom: ModelPoolHeadroom,
): readonly FanoutModelAssignment[] {
  if (!Number.isSafeInteger(count) || count < 1) {
    throw new Error('orchestration count must be a positive safe integer')
  }
  const candidates = eligibleCandidates(routes, capabilities)
    .filter(capability => capability.natures.includes(nature))
  if (candidates.length === 0) {
    throw new SubagentError(`no allowed auto-selectable model serves the "${nature}" work nature`, 'MODEL_UNAVAILABLE')
  }
  const remaining = new Map(headroom)
  return Array.from({ length: count }, () => assignOne(candidates, remaining, nature))
}
