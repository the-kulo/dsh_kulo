/** Local GLiClass router client: task text to work-nature scores. */

import { isModelWorkNature, type ModelWorkNature } from './model-selection.ts'

/**
 * Descriptive router labels. The nature is the text before the first colon.
 * Descriptions are load-bearing: bare nature names measured 58.3% accuracy on
 * the offline sample set versus 86.1% with descriptions.
 */
export const MODEL_ROUTER_LABELS: readonly string[] = [
  'code: writing, modifying, fixing, or debugging software code',
  'test: writing tests, running a test suite, or making tests deterministic',
  'research: analysis, investigation, comparison, or literature review',
  'discussion: opinions, pros and cons, design debate, team process',
  'sensitive: credentials, secrets, API keys, tokens, passwords, authentication, authorization',
  'simple: translation, summarization, formatting, email, or casual questions',
]

/** One router classification: the winning nature and every nature's score. */
export interface ModelRouterClassification {
  /** Winning work nature. */
  readonly nature: ModelWorkNature
  /** Score per work nature; a nature the router did not return is absent. */
  readonly scores: Readonly<Partial<Record<ModelWorkNature, number>>>
}

/** Transport options for {@link classifyWithModelRouter}. */
export interface ModelRouterClientOptions {
  /** Router base URL, for example `http://127.0.0.1:8765`. */
  readonly endpoint: string
  /** Label set to score; see {@link MODEL_ROUTER_LABELS}. */
  readonly labels: readonly string[]
  /** Wall-clock budget for one call. */
  readonly timeoutMs: number
  /** Transport override for tests; defaults to the global `fetch`. */
  readonly fetch?: typeof fetch
}

/** Minimal response body the router service returns. */
interface RouterResponse {
  readonly top?: unknown
  readonly scores?: unknown
}

function natureOfLabel(label: string): ModelWorkNature | undefined {
  const head = label.split(':', 1)[0]!.trim()
  return isModelWorkNature(head) ? head : undefined
}

/** Narrow an unknown scores payload to nature scores; undefined when malformed. */
function natureScores(value: unknown): Partial<Record<ModelWorkNature, number>> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const scores: Partial<Record<ModelWorkNature, number>> = {}
  for (const [key, score] of Object.entries(value)) {
    if (!isModelWorkNature(key) || typeof score !== 'number' || !Number.isFinite(score)) continue
    scores[key] = score
  }
  return scores
}

/**
 * Classify one task text against the local router. Any transport failure,
 * timeout, non-2xx response, or malformed body resolves undefined so the
 * caller can fall back to the keyword classifier.
 * @param text - Task description and prompt.
 * @param options - Endpoint, label set, timeout, and optional transport.
 * @param signal - Caller cancellation, combined with the timeout.
 * @returns The classification, or undefined when the router cannot answer.
 */
export async function classifyWithModelRouter(
  text: string,
  options: ModelRouterClientOptions,
  signal?: AbortSignal,
): Promise<ModelRouterClassification | undefined> {
  const transport = options.fetch ?? fetch
  const url = `${options.endpoint.replace(/\/+$/, '')}/v1/classify`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs)
  const forwardAbort = (): void => controller.abort()
  signal?.addEventListener('abort', forwardAbort, { once: true })
  try {
    const response = await transport(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, labels: options.labels, threshold: 0 }),
      signal: controller.signal,
    })
    if (!response.ok) return undefined
    const payload = await response.json() as RouterResponse
    const nature = typeof payload.top === 'string' ? natureOfLabel(payload.top) : undefined
    const scores = natureScores(payload.scores)
    if (nature === undefined || scores === undefined) return undefined
    return { nature, scores }
  } catch (error: unknown) {
    // The router is an enhancement; every failure path falls back to keywords.
    return undefined
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', forwardAbort)
  }
}
