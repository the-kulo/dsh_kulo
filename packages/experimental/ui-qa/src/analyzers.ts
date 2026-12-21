/**
 * Deterministic UI rules. Every rule is a pure function over one snapshot so it
 * can be unit-tested without a browser and reasoned about independently of the
 * vision judge that complements it.
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

import type { CategoryId, ElementSnapshot, Finding, Severity, UiSnapshot } from './types.ts'

/** Context every finding inherits from the step that produced it. */
export interface AnalyzeContext {
  /** Zero-based scenario step index. */
  readonly step: number
  /** Screenshot file name written for this step, when one was captured. */
  readonly screenshot: string | undefined
}

/** One deterministic rule. */
interface Rule {
  readonly id: string
  readonly category: CategoryId
  readonly run: (snapshot: UiSnapshot, ctx: AnalyzeContext) => readonly Finding[]
}

/** Per-rule output cap; a flooded report helps no reviewer. */
const MAX_PER_RULE = 25

/** Components of a parsed CSS color. */
interface Rgba {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

/**
 * Parse a computed CSS color.
 * @param value - computed color string.
 * @returns components in the 0-255 range plus alpha, or undefined.
 */
export function parseCssColor(value: string): Rgba | undefined {
  const trimmed = value.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3,8})$/.exec(trimmed)
  if (hex !== null) {
    const digits = hex[1] ?? ''
    const expanded = digits.length === 3 || digits.length === 4
      ? digits.split('').map(char => char + char).join('')
      : digits
    if (expanded.length !== 6 && expanded.length !== 8) return undefined
    return {
      r: Number.parseInt(expanded.slice(0, 2), 16),
      g: Number.parseInt(expanded.slice(2, 4), 16),
      b: Number.parseInt(expanded.slice(4, 6), 16),
      a: expanded.length === 8 ? Number.parseInt(expanded.slice(6, 8), 16) / 255 : 1,
    }
  }
  const match = /^rgba?\(([^)]+)\)$/.exec(trimmed)
  if (match === null) return undefined
  const parts = (match[1] ?? '').split(/[\s,/]+/).filter(part => part.length > 0)
  const channels = parts.slice(0, 3).map(part => (part.endsWith('%') ? Number.parseFloat(part) * 2.55 : Number(part)))
  if (channels.some(channel => !Number.isFinite(channel))) return undefined
  const alpha = parts.length > 3 ? Number.parseFloat(parts[3] ?? '1') : 1
  return { r: channels[0] ?? 0, g: channels[1] ?? 0, b: channels[2] ?? 0, a: Number.isFinite(alpha) ? alpha : 1 }
}

/**
 * Compute one channel's relative luminance contribution.
 * @param channel - 0-255 channel value.
 * @returns the linearized channel value.
 */
function channelLuminance(channel: number): number {
  const srgb = channel / 255
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
}

/**
 * Compute relative luminance of a color.
 * @param color - parsed color.
 * @returns luminance between 0 and 1.
 */
function relativeLuminance(color: Rgba): number {
  return 0.2126 * channelLuminance(color.r) + 0.7152 * channelLuminance(color.g) + 0.0722 * channelLuminance(color.b)
}

/**
 * Compute the WCAG contrast ratio of two colors.
 * @param foreground - text color.
 * @param background - backdrop color.
 * @returns ratio from 1 to 21.
 */
export function contrastRatio(foreground: Rgba, background: Rgba): number {
  const first = relativeLuminance(foreground)
  const second = relativeLuminance(background)
  const higher = Math.max(first, second)
  const lower = Math.min(first, second)
  return (higher + 0.05) / (lower + 0.05)
}

/**
 * Read a pixel length from a computed style value.
 * @param value - computed value such as `16px`.
 * @returns the number, or undefined when absent or not absolute.
 */
function pixels(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const match = /^(-?[\d.]+)px$/.exec(value.trim())
  if (match === null) return undefined
  return Number(match[1])
}

/**
 * Decide whether an element paints anything a person could see.
 * @param element - candidate element.
 * @returns whether it is visible.
 */
function isRendered(element: ElementSnapshot): boolean {
  const { rect, styles } = element
  if (rect.width <= 0 || rect.height <= 0) return false
  if (styles['display'] === 'none' || styles['visibility'] === 'hidden') return false
  const opacity = Number(styles['opacity'])
  return !Number.isFinite(opacity) || opacity > 0
}

/**
 * Whether an element is large enough that its text counts as large type.
 * @param element - candidate element.
 * @returns whether WCAG large-text thresholds apply.
 */
function isLargeText(element: ElementSnapshot): boolean {
  const size = pixels(element.styles['fontSize']) ?? 16
  const weight = Number(element.styles['fontWeight'])
  const bold = Number.isFinite(weight) ? weight >= 700 : false
  return size >= 24 || (size >= 18.66 && bold)
}

/**
 * Decide whether a background color reads as a deliberate colored fill.
 * @param value - computed background color.
 * @returns whether the fill is strongly colored rather than neutral chrome.
 */
function isColoredFill(value: string): boolean {
  const color = parseCssColor(value)
  if (color === undefined || color.a < 0.5) return false
  const spread = Math.max(color.r, color.g, color.b) - Math.min(color.r, color.g, color.b)
  return spread > 48
}

/**
 * Build one finding.
 * @param rule - rule identifier.
 * @param category - rubric category.
 * @param severity - reported severity.
 * @param title - short problem statement.
 * @param detail - human impact.
 * @param ctx - step context.
 * @param element - element descriptor, when scoped.
 * @returns the finding.
 */
function finding(
  rule: string,
  category: CategoryId,
  severity: Severity,
  title: string,
  detail: string,
  ctx: AnalyzeContext,
  element?: string,
): Finding {
  return {
    rule,
    category,
    severity,
    title,
    detail,
    element,
    source: 'analyzer',
    evidence: { step: ctx.step, url: '', screenshot: ctx.screenshot },
  }
}

/** Text-bearing leaf elements whose own text is what a person reads. */
function readableText(element: ElementSnapshot): string | undefined {
  const text = element.ownText
  return text !== undefined && text.length > 0 ? text : undefined
}

const RULES: readonly Rule[] = [
  {
    id: 'contrast.insufficient',
    category: 'color-contrast',
    run: (snapshot, ctx) => {
      const out: Finding[] = []
      for (const element of snapshot.elements) {
        if (!isRendered(element) || readableText(element) === undefined) continue
        const foreground = parseCssColor(element.styles['color'] ?? '')
        const backgroundValue = element.styles['resolvedBackground']
        const background = backgroundValue === undefined ? undefined : parseCssColor(backgroundValue)
        if (foreground === undefined || background === undefined) continue
        const required = isLargeText(element) ? 3 : 4.5
        const ratio = contrastRatio(foreground, background)
        if (ratio >= required) continue
        const severity: Severity = ratio < 3 ? 'major' : 'minor'
        out.push(finding(
          'contrast.insufficient',
          'color-contrast',
          severity,
          `Low contrast text "${readableText(element)?.slice(0, 40)}"`,
          `Contrast is ${ratio.toFixed(2)}:1 but WCAG AA needs ${required}:1. A person reading in bright light or with weak vision will struggle.`,
          ctx,
          element.selector,
        ))
        if (out.length >= MAX_PER_RULE) break
      }
      return out
    },
  },
  {
    id: 'typography.tinyText',
    category: 'typography',
    run: (snapshot, ctx) => {
      const out: Finding[] = []
      for (const element of snapshot.elements) {
        if (!isRendered(element) || readableText(element) === undefined) continue
        const size = pixels(element.styles['fontSize'])
        if (size === undefined || size >= 12) continue
        out.push(finding(
          'typography.tinyText',
          'typography',
          'minor',
          `Very small text (${size}px)`,
          'Body text below 12px strains the eyes on standard displays and is unreadable on high-density mobile screens.',
          ctx,
          element.selector,
        ))
        if (out.length >= MAX_PER_RULE) break
      }
      return out
    },
  },
  {
    id: 'interaction.smallTarget',
    category: 'interaction',
    run: (snapshot, ctx) => {
      // A touch client needs the larger target; a pointer tolerates WCAG AA's 24px.
      const minimum = snapshot.viewport.width < 640 ? 44 : 24
      const out: Finding[] = []
      for (const element of snapshot.elements) {
        if (!element.interactive || !isRendered(element)) continue
        if (element.rect.width >= minimum && element.rect.height >= minimum) continue
        const inlineLink = element.tag === 'a' && (element.styles['display'] ?? '') === 'inline'
        out.push(finding(
          'interaction.smallTarget',
          'interaction',
          inlineLink ? 'nit' : 'minor',
          `Small target ${element.rect.width}x${element.rect.height}px`,
          `Targets under ${minimum}x${minimum}px are hard to hit, which reads as an unpolished product.`,
          ctx,
          element.selector,
        ))
        if (out.length >= MAX_PER_RULE) break
      }
      return out
    },
  },
  {
    id: 'responsive.horizontalOverflow',
    category: 'responsive',
    run: (snapshot, ctx) => {
      if (snapshot.scrollWidth <= snapshot.viewport.width + 1) return []
      const offenders = snapshot.elements
        .filter(element => element.rect.x + element.rect.width > snapshot.viewport.width + 4)
        .slice(0, 5)
        .map(element => element.selector)
      return [finding(
        'responsive.horizontalOverflow',
        'responsive',
        'major',
        `Page is ${snapshot.scrollWidth}px wide in a ${snapshot.viewport.width}px viewport`,
        'Content forces horizontal scrolling, so a person must pan sideways to read it. Offending elements: '
          + (offenders.join(', ') || 'unknown') + '.',
        ctx,
      )]
    },
  },
  {
    id: 'responsive.missingViewportMeta',
    category: 'responsive',
    run: (snapshot, ctx) => {
      if (snapshot.hasViewportMeta) return []
      return [finding(
        'responsive.missingViewportMeta',
        'responsive',
        'minor',
        'No viewport meta tag',
        'Without a viewport declaration a phone renders the page at desktop width and scales it down, making text and targets tiny.',
        ctx,
      )]
    },
  },
  {
    id: 'responsive.offscreenContent',
    category: 'responsive',
    run: (snapshot, ctx) => {
      // A panel can clip its own content while the document stays narrow, so
      // scrollWidth reports no overflow and the controls become unreachable.
      if (snapshot.scrollWidth > snapshot.viewport.width + 1) return []
      const offscreen = snapshot.elements
        .filter(element => element.interactive && isRendered(element))
        .filter(element => element.name !== undefined || readableText(element) !== undefined)
        .filter(element => element.rect.x + element.rect.width > snapshot.viewport.width + 4)
        .slice(0, 5)
      if (offscreen.length === 0) return []
      return [finding(
        'responsive.offscreenContent',
        'responsive',
        'minor',
        `${offscreen.length} reachable controls are clipped at the viewport edge`,
        'The page does not scroll to them and the panel clips them, so they cannot be operated. Offending elements: '
          + offscreen.map(element => element.selector).join(', ') + '.',
        ctx,
      )]
    },
  },
  {
    id: 'media.brokenImage',
    category: 'media',
    run: (snapshot, ctx) => {
      const out: Finding[] = []
      for (const image of snapshot.images) {
        if (image.src === undefined || image.complete === false) continue
        if (image.naturalWidth > 0 || image.naturalHeight > 0) continue
        out.push(finding(
          'media.brokenImage',
          'media',
          'major',
          `Broken image (${image.selector})`,
          'A picture that fails to load leaves a hole in the layout and makes the whole screen look unfinished.',
          ctx,
          image.selector,
        ))
        if (out.length >= MAX_PER_RULE) break
      }
      return out
    },
  },
  {
    id: 'media.missingAlt',
    category: 'media',
    run: (snapshot, ctx) => {
      const out: Finding[] = []
      for (const image of snapshot.images) {
        if (image.alt !== undefined) continue
        out.push(finding(
          'media.missingAlt',
          'media',
          'nit',
          `Image has no alt text (${image.selector})`,
          'A missing alternative means a screen reader announces nothing useful, and the image is meaningless when it fails to load.',
          ctx,
          image.selector,
        ))
        if (out.length >= MAX_PER_RULE) break
      }
      return out
    },
  },
  {
    id: 'forms.placeholderOnlyLabel',
    category: 'forms',
    run: (snapshot, ctx) => {
      const labelled = new Set<string>()
      for (const element of snapshot.elements) {
        if (element.tag !== 'label') continue
        const target = element.attrs['for']
        if (target !== undefined && target.length > 0) labelled.add(target)
      }
      const out: Finding[] = []
      for (const element of snapshot.elements) {
        if (!['input', 'textarea', 'select'].includes(element.tag)) continue
        if (element.attrs['placeholder'] === undefined) continue
        const named = element.attrs['aria-label'] !== undefined
          || element.attrs['aria-labelledby'] !== undefined
          || (element.attrs['id'] !== undefined && labelled.has(element.attrs['id']))
        if (named) continue
        out.push(finding(
          'forms.placeholderOnlyLabel',
          'forms',
          'major',
          `Input relies on placeholder as its only label (${element.selector})`,
          'A placeholder disappears while typing, so a person who pauses mid-form no longer knows what the field wanted.',
          ctx,
          element.selector,
        ))
        if (out.length >= MAX_PER_RULE) break
      }
      return out
    },
  },
  {
    id: 'forms.labelWithoutControl',
    category: 'forms',
    run: (snapshot, ctx) => {
      const ids = new Set(snapshot.elements.map(element => element.attrs['id']).filter((id): id is string => id !== undefined))
      const out: Finding[] = []
      for (const element of snapshot.elements) {
        if (element.tag !== 'label') continue
        const target = element.attrs['for']
        if (target !== undefined && target.length > 0 && !ids.has(target)) {
          out.push(finding(
            'forms.labelWithoutControl',
            'forms',
            'minor',
            `Label points at a missing control (${element.selector})`,
            'Clicking the label does nothing, which reads as a broken form even though nothing is technically invalid.',
            ctx,
            element.selector,
          ))
        }
        if (out.length >= MAX_PER_RULE) break
      }
      return out
    },
  },
  {
    id: 'consistency.fontFamily',
    category: 'consistency',
    run: (snapshot, ctx) => {
      const families = new Set<string>()
      for (const element of snapshot.elements) {
        if (!isRendered(element) || readableText(element) === undefined) continue
        const family = (element.styles['fontFamily'] ?? '').split(',')[0]?.trim().replace(/["']/g, '') ?? ''
        if (family.length > 0) families.add(family.toLowerCase())
      }
      if (families.size <= 3) return []
      return [finding(
        'consistency.fontFamily',
        'consistency',
        'minor',
        `${families.size} different font families on one screen`,
        `Mixed families (${[...families].slice(0, 6).join(', ')}) make a product feel assembled from unrelated screens instead of one system.`,
        ctx,
      )]
    },
  },
  {
    id: 'consistency.controlStyle',
    category: 'consistency',
    run: (snapshot, ctx) => {
      const signatures = new Map<string, number>()
      for (const element of snapshot.elements) {
        const buttonLike = element.tag === 'button'
          || element.role === 'button'
          || (element.tag === 'input' && (element.attrs['type'] === 'submit' || element.attrs['type'] === 'button'))
        if (!buttonLike || !isRendered(element)) continue
        const signature = [
          element.rect.height,
          element.styles['borderRadius'] ?? '',
          element.styles['backgroundColor'] ?? '',
          element.styles['color'] ?? '',
        ].join('|')
        signatures.set(signature, (signatures.get(signature) ?? 0) + 1)
      }
      if (signatures.size <= 2) return []
      return [finding(
        'consistency.controlStyle',
        'consistency',
        'minor',
        `${signatures.size} visually distinct button styles in one view`,
        'When buttons that do similar jobs look different, a person cannot tell which is primary and stops trusting the interface.',
        ctx,
      )]
    },
  },
  {
    id: 'spacing.offScale',
    category: 'spacing',
    run: (snapshot, ctx) => {
      // Margins stay out: user-agent defaults on headings and paragraphs are
      // frequently off-grid and would drown the authored values that matter.
      const keys = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'columnGap', 'rowGap'] as const
      const examples: string[] = []
      for (const element of snapshot.elements) {
        // Only authored styling can be on a shared scale; user-agent defaults cannot.
        if (element.attrs['class'] === undefined && element.attrs['id'] === undefined) continue
        if (!isRendered(element)) continue
        for (const key of keys) {
          const value = pixels(element.styles[key])
          if (value === undefined || value === 0) continue
          if (Math.abs(value % 4) < 0.01) continue
          const example = `${element.selector} ${key}=${element.styles[key]}`
          if (!examples.includes(example)) examples.push(example)
          if (examples.length >= 6) break
        }
        if (examples.length >= 6) break
      }
      if (examples.length < 4) return []
      return [finding(
        'spacing.offScale',
        'spacing',
        'nit',
        'Spacing values off the 4px rhythm',
        `Values such as ${examples.slice(0, 3).join(', ')} break the shared grid, so gaps drift apart screen by screen.`,
        ctx,
      )]
    },
  },
  {
    id: 'visual-hierarchy.multiplePrimaries',
    category: 'visual-hierarchy',
    run: (snapshot, ctx) => {
      const primaries: string[] = []
      for (const element of snapshot.elements) {
        if (!element.interactive || !isRendered(element)) continue
        const named = `${element.attrs['class'] ?? ''} ${element.attrs['id'] ?? ''} ${element.attrs['role'] ?? ''}`
        const looksPrimary = /primary|cta|main-action|btn-main/i.test(named)
          || (element.tag === 'input' && element.attrs['type'] === 'submit')
          || (element.role === 'button' && isColoredFill(element.styles['backgroundColor'] ?? ''))
        if (!looksPrimary) continue
        if (element.rect.y >= snapshot.viewport.height) continue
        primaries.push(element.selector)
        if (primaries.length >= MAX_PER_RULE) break
      }
      if (primaries.length < 3) return []
      return [finding(
        'visual-hierarchy.multiplePrimaries',
        'visual-hierarchy',
        'major',
        `${primaries.length} competing primary actions in one view`,
        'When several controls all look like the main action, a person cannot tell what to do next and hesitates.',
        ctx,
        primaries.slice(0, 5).join(', '),
      )]
    },
  },
  {
    id: 'content.headingOrder',
    category: 'content',
    run: (snapshot, ctx) => {
      let previous = 0
      const skips: string[] = []
      for (const heading of snapshot.headings) {
        if (previous !== 0 && heading.level > previous + 1) {
          skips.push(`h${previous} to h${heading.level}`)
        }
        previous = heading.level
      }
      if (skips.length === 0) return []
      return [finding(
        'content.headingOrder',
        'content',
        'minor',
        `Heading levels skip (${skips.join(', ')})`,
        'Skipped levels break the document outline, so a person navigating by headings loses the shape of the page.',
        ctx,
      )]
    },
  },
  {
    id: 'interaction.focusSuppressed',
    category: 'interaction',
    run: (snapshot, ctx) => {
      if (snapshot.outlineSuppressedSelectors.length === 0) return []
      const focusable = snapshot.elements.filter(element => element.interactive && isRendered(element)).length
      if (focusable === 0) return []
      return [finding(
        'interaction.focusSuppressed',
        'interaction',
        'major',
        'Focus outline suppressed by stylesheet',
        `Rules such as ${snapshot.outlineSuppressedSelectors.slice(0, 3).join(', ')} remove the keyboard focus indicator, so a person tabbing through the page cannot see where they are.`,
        ctx,
      )]
    },
  },
]

/**
 * Run every rule over one snapshot and deduplicate by rule and element.
 * @param snapshot - observed page state.
 * @param ctx - step context.
 * @returns findings, deduplicated and ordered by rule id.
 */
export function analyzeSnapshot(snapshot: UiSnapshot, ctx: AnalyzeContext): readonly Finding[] {
  const merged: Finding[] = []
  for (const rule of RULES) {
    for (const item of rule.run(snapshot, ctx)) {
      merged.push({ ...item, evidence: { ...item.evidence, url: snapshot.url } })
    }
  }
  const seen = new Set<string>()
  const unique: Finding[] = []
  for (const item of merged) {
    const key = `${item.rule}\u0000${item.element ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(item)
  }
  return unique.sort((left, right) => left.rule.localeCompare(right.rule))
}

/**
 * Rules exposed for documentation and tests.
 * @returns the rule identifiers in execution order.
 */
export function ruleIds(): readonly string[] {
  return RULES.map(rule => rule.id)
}
