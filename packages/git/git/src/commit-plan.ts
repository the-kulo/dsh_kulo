/**
 * AI commit planning for the auto-commit consumer.
 *
 * One model call groups a turn's changed paths into functional-module commits;
 * the session's routed model is tried first and the model-gateway routes after
 * it, so a failing route costs an attempt but never the turn's commit.
 * @module @deepseek-ai/dsh-git/src/commit-plan
 */

import type { Context } from '@deepseek-ai/cordis'
import type { GenerateOptions, LlmRuntime, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'

/** Hard cap on groups one plan may return; the remaining paths stay unplanned. */
const MAX_GROUPS = 8
/** Hard cap on change lines rendered into the prompt. */
const MAX_CHANGES = 200
/** Hard cap on recent subjects rendered into the prompt. */
const MAX_RECENT_SUBJECTS = 10
/** Hard cap on one generated subject after normalization. */
const MAX_SUBJECT_CHARS = 120
/** Generation cap for one planning call: enough to list up to 200 changed paths in its JSON answer. */
const PLAN_MAX_TOKENS = 8192

/** The planner's system instruction; model-facing text pinned verbatim. */
export const PLAN_SYSTEM = [
  'You split one development turn\'s file changes into coherent git commits.',
  'Return ONLY a JSON array, no prose and no code fence. Each element:',
  '{"module": "<short functional module name>", "paths": ["<repo-relative path>"], "message": "<imperative subject, at most 72 characters, no trailing period>"}',
  'Rules:',
  '- Every listed path appears exactly once across all elements; never invent or omit a path.',
  '- Group by functional area (one concern per commit), not by file type or directory depth.',
  '- Match the language and style of the recent subjects shown below.',
  '- The message describes the change, not the file list.',
].join('\n')

/** One planned commit: a functional module, its paths, and its subject. */
export interface PlannedCommit {
  /** Short module name the model chose; informational for the caller. */
  readonly module: string
  /** Repository-relative paths that belong to this commit. */
  readonly paths: readonly string[]
  /** Single-line commit subject. */
  readonly message: string
}

/** One changed path as the planner sees it. */
export interface CommitPlanChange {
  /** Repository-relative path with POSIX separators. */
  readonly path: string
  /** git porcelain state word (`added`, `modified`, `deleted`, ...). */
  readonly state: string
}

/** Everything one planning call is allowed to know. */
export interface CommitPlanInput {
  readonly changes: readonly CommitPlanChange[]
  /** Session that produced the changes; appended to every message body. */
  readonly sessionId: SessionId
  /** Recent commit subjects, oldest first, for style matching. */
  readonly recentSubjects: readonly string[]
}

/** Bounds for one planning call. */
export interface CommitPlanConfig {
  /** Route attempts, including the session route. */
  readonly attempts: number
  /** Per-attempt wall-clock bound in milliseconds. */
  readonly timeoutMs: number
}

/** A resolved provider/model pair. */
export interface PlanRoute {
  readonly provider: string
  readonly model: string
}

function routeKey(route: PlanRoute): string {
  return `${route.provider} ${route.model}`
}

/**
 * Render the planning user message: the changed paths plus style examples.
 * @param input - changes, session id, and recent subjects.
 * @returns the model-facing user text.
 */
export function renderPlanPrompt(input: CommitPlanInput): string {
  const changes = input.changes
    .slice(0, MAX_CHANGES)
    .map(change => `- ${change.state} ${change.path}`)
    .join('\n')
  const subjects = input.recentSubjects
    .slice(0, MAX_RECENT_SUBJECTS)
    .map(subject => `- ${subject}`)
    .join('\n')
  return [
    'Changed paths (state path):',
    changes === '' ? '- (none)' : changes,
    '',
    'Recent commit subjects (match their language and style):',
    subjects === '' ? '- (no recent commits)' : subjects,
    '',
    `Session id: ${input.sessionId}`,
  ].join('\n')
}

/**
 * Parse and validate one plan reply. Unknown paths and duplicate claims are
 * dropped (they stay unplanned); a structurally unusable reply yields undefined.
 * @param text - raw model output, optionally fenced.
 * @param knownPaths - paths the caller actually observed.
 * @returns the planned commits, or undefined when the reply cannot be used.
 */
export function parsePlan(text: string, knownPaths: ReadonlySet<string>): readonly PlannedCommit[] | undefined {
  const parsed = parseJsonArray(text)
  if (parsed === undefined) return undefined

  const claimed = new Set<string>()
  const groups: PlannedCommit[] = []
  for (const entry of parsed) {
    if (groups.length >= MAX_GROUPS) break
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined
    const record = entry as Record<string, unknown>
    const message = normalizeSubject(record['message'])
    if (message === undefined) return undefined
    const rawPaths = record['paths']
    if (!Array.isArray(rawPaths)) return undefined

    const paths: string[] = []
    for (const candidate of rawPaths) {
      if (typeof candidate !== 'string' || !knownPaths.has(candidate) || claimed.has(candidate)) continue
      claimed.add(candidate)
      paths.push(candidate)
    }
    if (paths.length === 0) continue
    const module = typeof record['module'] === 'string' && record['module'].trim() !== ''
      ? record['module'].trim().slice(0, 60)
      : 'change'
    groups.push({ module, paths, message })
  }
  return groups.length === 0 ? undefined : groups
}

/**
 * Order the routes one planning call may use: the session route first, then the
 * live model-gateway routes in table order.
 * @param current - session route, when the header carries one.
 * @param routing - configured gateway routing table.
 * @param liveProviders - registered provider ids.
 * @param attempts - maximum number of routes to return.
 * @returns distinct routes in attempt order.
 */
export function selectPlanRoutes(
  current: PlanRoute | undefined,
  routing: readonly PlanRoute[],
  liveProviders: ReadonlySet<string>,
  attempts: number,
): readonly PlanRoute[] {
  const ordered: PlanRoute[] = current === undefined ? [] : [current]
  const seen = new Set(ordered.map(routeKey))
  for (const route of routing) {
    if (!liveProviders.has(route.provider)) continue
    const key = routeKey(route)
    if (seen.has(key)) continue
    seen.add(key)
    ordered.push({ provider: route.provider, model: route.model })
  }
  return ordered.slice(0, Math.max(1, attempts))
}

/**
 * Ask the model to group the turn's changes into commits, trying the session
 * route and then the gateway routes. Never throws: an unavailable planner yields
 * undefined so the caller can keep the turn's changes with its template commit.
 * @param ctx - Host context; `llm` and `modelGatewaySettings` are read when mounted.
 * @param input - changes, session id, and recent subjects.
 * @param config - attempt count and per-attempt timeout.
 * @param sessionRoute - route the session ran on, attempted first.
 * @returns planned commits, or undefined when no route produced a usable plan.
 */
export async function planCommits(
  ctx: Context,
  input: CommitPlanInput,
  config: CommitPlanConfig,
  sessionRoute: PlanRoute | undefined,
): Promise<readonly PlannedCommit[] | undefined> {
  const llm = ctx.get('llm') as LlmRuntime | undefined
  if (llm === undefined) return undefined

  const gateway = ctx.get('modelGatewaySettings') as {
    current(): { enabled: boolean; routing: readonly PlanRoute[] }
  } | undefined
  const settings = gateway?.current()
  const routing = settings !== undefined && settings.enabled ? settings.routing : []
  const live = new Set(llm.listProviders().map(provider => provider.id))
  const routes = selectPlanRoutes(sessionRoute, routing, live, config.attempts)
  if (routes.length === 0) return undefined

  const messages: GenerateOptions['messages'] = [
    { role: 'user', content: [{ type: 'text', text: renderPlanPrompt(input) }] },
  ]
  const knownPaths = new Set(input.changes.map(change => change.path))

  for (const route of routes) {
    try {
      const signal = AbortSignal.timeout(config.timeoutMs)
      // The planner only re-formats paths it was given, so thinking tokens burn
      // its output budget without improving the plan: run each route at its
      // lowest exposed reasoning effort instead of the route default (which is
      // "high" for DeepSeek account models).
      const call = await llm.prepareCall(
        { provider: route.provider, model: route.model, maxTokens: PLAN_MAX_TOKENS },
        signal,
        (controls, model) => {
          const effort = model.reasoning?.efforts[0]?.id
          return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
        },
      )
      const options: GenerateOptions = {
        ...call.config,
        messages,
        system: PLAN_SYSTEM,
        signal,
      }
      const text = await collectText(call.stream(options))
      const plan = parsePlan(text, knownPaths)
      if (plan !== undefined) return plan
      ctx.logger.warn(`dsh-git: commit plan from ${route.provider}/${route.model} was unusable`)
    } catch (error: unknown) {
      ctx.logger.warn(`dsh-git: commit planning on ${route.provider}/${route.model} failed: ${String(error)}`)
    }
  }
  return undefined
}

/**
 * Consume one stream into text, turning a terminal failure finish into a throw.
 * @param stream - the prepared call's chunk stream.
 * @returns the concatenated text blocks.
 */
async function collectText(stream: AsyncIterable<StreamChunk>): Promise<string> {
  let text = ''
  for await (const chunk of stream) {
    if (chunk.type === 'text-delta') text += chunk.text
    else if (chunk.type === 'finish' && (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted')) {
      throw chunk.reason.failure
    }
  }
  return text
}

/** Read a fenced or bare JSON array reply. */
function parseJsonArray(text: string): readonly unknown[] | undefined {
  const trimmed = text.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
  try {
    const parsed: unknown = JSON.parse(fenced?.[1]?.trim() ?? trimmed)
    return Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/** Reduce a reply field to one bounded subject line. */
function normalizeSubject(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const firstLine = (value.trim().split('\n')[0] ?? '').trim()
  if (firstLine === '') return undefined
  return firstLine.length <= MAX_SUBJECT_CHARS ? firstLine : `${firstLine.slice(0, MAX_SUBJECT_CHARS - 1)}…`
}
