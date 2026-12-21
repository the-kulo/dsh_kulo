/**
 * Vision judge: asks a multimodal model to look at one screenshot the way a
 * person would and report only grounded, categorized problems.
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

import { CATEGORIES, category } from './rubric.ts'
import type { CategoryId, Finding, Severity, UiSnapshot } from './types.ts'

/** Provider endpoint configuration. */
export interface VisionJudgeOptions {
  /** OpenAI-compatible base URL ending in `/v1`. */
  readonly baseUrl: string
  /** API key sent as a bearer token. */
  readonly apiKey: string
  /** Model identifier that accepts image input. */
  readonly model: string
  /** Request timeout; defaults to 60 seconds. */
  readonly timeoutMs?: number
}

/** One judge-reported problem before evidence is attached. */
export interface VisionFinding {
  readonly rule: string
  readonly category: CategoryId
  readonly severity: Severity
  readonly title: string
  readonly detail: string
  readonly element: string | undefined
}

/** One screenshot review request. */
export interface ReviewRequest {
  /** PNG bytes of the observed viewport. */
  readonly screenshot: Buffer
  /** Snapshot taken at the same moment. */
  readonly snapshot: UiSnapshot
  /** Zero-based scenario step index. */
  readonly step: number
  /** Who is using the product. */
  readonly role: string
  /** What that person is trying to do. */
  readonly goal: string
}

const VALID_SEVERITIES: ReadonlySet<string> = new Set(['blocker', 'major', 'minor', 'nit'])

/**
 * Build a judge from the environment, or undefined when unconfigured.
 * @returns the configured judge, or undefined.
 */
export function visionJudgeFromEnv(): VisionJudge | undefined {
  const baseUrl = process.env['UIQA_LLM_BASE_URL']
  const apiKey = process.env['UIQA_LLM_API_KEY']
  const model = process.env['UIQA_LLM_MODEL']
  if (baseUrl === undefined || apiKey === undefined || model === undefined) return undefined
  return new VisionJudge({ baseUrl: baseUrl.replace(/\/+$/, ''), apiKey, model })
}

/**
 * A multimodal model that judges one screen at a time.
 */
export class VisionJudge {
  private readonly timeoutMs: number

  /**
   * @param options - endpoint, credential, and model.
   */
  constructor(private readonly options: VisionJudgeOptions) {
    this.timeoutMs = options.timeoutMs ?? 60_000
  }

  /**
   * Review one screenshot.
   * @param request - screenshot, snapshot, and persona context.
   * @returns judge findings carrying this step's evidence.
 */
  async review(request: ReviewRequest): Promise<readonly Finding[]> {
    const response = await this.complete(request)
    const parsed = parseFindings(response)
    return parsed.findings.map(item => ({
      rule: item.rule,
      category: item.category,
      severity: item.severity,
      title: item.title,
      detail: item.detail,
      element: item.element,
      source: 'judge',
      evidence: { step: request.step, url: request.snapshot.url, screenshot: undefined },
    }))
  }

  /**
   * Call the chat completion endpoint and return its text.
   * @param request - review request.
   * @returns the raw assistant text.
   */
  private async complete(request: ReviewRequest): Promise<string> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await fetch(`${this.options.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          model: this.options.model,
          temperature: 0,
          messages: [
            { role: 'system', content: JUDGE_POLICY },
            {
              role: 'user',
              content: [
                { type: 'text', text: judgePrompt(request) },
                {
                  type: 'image_url',
                  image_url: { url: `data:image/png;base64,${request.screenshot.toString('base64')}` },
                },
              ],
            },
          ],
        }),
        signal: controller.signal,
      })
      if (!response.ok) {
        const body = await response.text()
        throw new Error(`ui-qa: judge responded ${response.status}: ${body.slice(0, 300)}`)
      }
      const payload = await response.json() as {
        choices?: readonly { message?: { content?: unknown } }[]
      }
      const content = payload.choices?.[0]?.message?.content
      if (typeof content !== 'string' || content.length === 0) {
        throw new Error('ui-qa: judge returned no text content')
      }
      return content
    } finally {
      clearTimeout(timer)
    }
  }
}

/** Fixed policy sent as the judge's system prompt. */
const JUDGE_POLICY = `You are a demanding product reviewer with a design and usability background. You look at ONE screenshot of a real product screen and judge it the way a first-time user notices problems, not the way a test suite does.

Judge only what the screenshot proves. Never invent controls, text, or states you cannot see. Ignore the product domain, branding taste, and any political or sensitive judgement; focus on whether a person can read, understand, and operate this screen.

For each problem return one object with exactly these members:
- rule: a stable dotted id you choose, kebab-case after the dot, for example "hierarchy.competing-primaries"
- category: exactly one of ${CATEGORIES.map(category => category.id).join(', ')}
- severity: exactly one of blocker, major, minor, nit
- title: one short sentence naming the problem
- detail: two or three sentences explaining what a person experiences and why it hurts
- element: a short description of the on-screen element, or null when the problem is screen-wide

Severity means: blocker = a person cannot complete their task; major = a person is misled, confused, or blocked partway; minor = a person notices polish or consistency problems; nit = a small taste issue.

Return a JSON array of such objects and nothing else. Return an empty array when the screen genuinely has no observable problem. Do not pad the list.`

/**
 * Render the user message grounding the judge in the persona and the DOM.
 * @param request - review request.
 * @returns the prompt text.
 */
function judgePrompt(request: ReviewRequest): string {
  const { snapshot } = request
  const controls = snapshot.elements
    .filter(element => element.interactive && element.rect.y < snapshot.viewport.height)
    .slice(0, 40)
    .map(element => `- ${element.tag}${element.name === undefined ? '' : ` "${element.name.slice(0, 60)}"`} at y=${element.rect.y}`)
    .join('\n')
  const headings = snapshot.headings.slice(0, 20).map(heading => `h${heading.level} ${heading.text.slice(0, 60)}`).join('\n')
  return `PERSONA
Role: ${request.role}
Goal: ${request.goal}

SCREEN
URL: ${snapshot.url}
Title: ${snapshot.title}
Viewport: ${snapshot.viewport.width}x${snapshot.viewport.height}

VISIBLE HEADINGS
${headings || '(none)'}

OPERABLE CONTROLS
${controls || '(none)'}

Look at the screenshot and report the problems a person like this would actually notice.`
}

/**
 * Parse and validate the judge's text into findings.
 * @param text - raw assistant text.
 * @returns accepted findings and how many entries were dropped.
 */
export function parseFindings(text: string): { readonly findings: readonly VisionFinding[]; readonly dropped: number } {
  const value = extractJson(text)
  if (!Array.isArray(value)) return { findings: [], dropped: 1 }
  const findings: VisionFinding[] = []
  let dropped = 0
  for (const entry of value) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      dropped += 1
      continue
    }
    const record = entry as Record<string, unknown>
    const rule = record['rule']
    const title = record['title']
    const detail = record['detail']
    const categoryValue = record['category']
    const severityValue = record['severity']
    const element = record['element']
    const matched = typeof categoryValue === 'string' ? category(categoryValue as CategoryId) : undefined
    if (typeof rule !== 'string' || rule.length === 0
      || typeof title !== 'string' || title.length === 0
      || typeof detail !== 'string' || detail.length === 0
      || matched === undefined
      || typeof severityValue !== 'string' || !VALID_SEVERITIES.has(severityValue)) {
      dropped += 1
      continue
    }
    findings.push({
      rule,
      category: matched.id,
      severity: severityValue as Severity,
      title,
      detail,
      element: typeof element === 'string' && element.length > 0 ? element : undefined,
    })
  }
  return { findings, dropped }
}

/**
 * Extract the first JSON array embedded in model text.
 * @param text - raw assistant text, possibly fenced.
 * @returns the parsed value, or undefined.
 */
function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)
  const candidate = fenced?.[1] ?? text
  const start = candidate.indexOf('[')
  const end = candidate.lastIndexOf(']')
  if (start === -1 || end <= start) return undefined
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as unknown
  } catch {
    return undefined
  }
}
