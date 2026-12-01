import { describe, expect, it } from 'vitest'
import { analyzeSnapshot, contrastRatio, parseCssColor, ruleIds } from '../src/analyzers.ts'
import type { ElementSnapshot, Finding, UiSnapshot } from '../src/types.ts'

/** Build one element with sensible defaults. */
function element(partial: Partial<ElementSnapshot>): ElementSnapshot {
  return {
    tag: 'div',
    selector: 'div.test',
    role: undefined,
    name: undefined,
    rect: { x: 0, y: 0, width: 100, height: 20 },
    styles: {},
    interactive: false,
    text: undefined,
    ownText: undefined,
    attrs: {},
    ...partial,
  }
}

/** Build a minimal snapshot with overrides. */
function snapshot(partial: Partial<UiSnapshot>): UiSnapshot {
  return {
    url: 'https://example.test/',
    title: 'Example',
    lang: 'en',
    viewport: { width: 1280, height: 800 },
    scrollWidth: 1280,
    scrollHeight: 800,
    hasViewportMeta: true,
    outlineSuppressedSelectors: [],
    elements: [],
    images: [],
    headings: [],
    ...partial,
  }
}

/** Collect the rules that produced findings. */
function rules(findings: readonly Finding[]): string[] {
  return [...new Set(findings.map(item => item.rule))].sort()
}

const context = { step: 0, screenshot: undefined }

describe('color math', () => {
  it('parses hex and rgb colors', () => {
    expect(parseCssColor('#ffffff')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseCssColor('rgb(0, 0, 0)')).toEqual({ r: 0, g: 0, b: 0, a: 1 })
    expect(parseCssColor('rgba(0, 0, 0, 0.5)')).toEqual({ r: 0, g: 0, b: 0, a: 0.5 })
    expect(parseCssColor('not-a-color')).toBeUndefined()
  })

  it('computes black on white as 21:1', () => {
    const ratio = contrastRatio(parseCssColor('#000000')!, parseCssColor('#ffffff')!)
    expect(ratio).toBeCloseTo(21, 1)
  })
})

describe('contrast rule', () => {
  it('flags grey body text on white', () => {
    const text = element({
      ownText: 'grey paragraph',
      styles: { color: '#9a9a9a', fontSize: '16px', resolvedBackground: '#ffffff' },
    })
    const findings = analyzeSnapshot(snapshot({ elements: [text] }), context)
    expect(rules(findings)).toContain('contrast.insufficient')
    expect(findings.find(item => item.rule === 'contrast.insufficient')?.severity).toBe('major')
  })

  it('accepts text that meets AA', () => {
    const text = element({
      ownText: 'readable paragraph',
      styles: { color: '#595959', fontSize: '16px', resolvedBackground: '#ffffff' },
    })
    expect(rules(analyzeSnapshot(snapshot({ elements: [text] }), context))).not.toContain('contrast.insufficient')
  })

  it('ignores containers whose text lives in children', () => {
    const container = element({ text: 'child text', ownText: undefined, styles: {} })
    expect(rules(analyzeSnapshot(snapshot({ elements: [container] }), context))).not.toContain('contrast.insufficient')
  })
})

describe('typography rules', () => {
  it('flags text below 12px', () => {
    const tiny = element({ ownText: 'fine print', styles: { fontSize: '10px' } })
    const findings = analyzeSnapshot(snapshot({ elements: [tiny] }), context)
    expect(findings.find(item => item.rule === 'typography.tinyText')?.element).toBe('div.test')
  })

  it('flags more than three font families', () => {
    const elements = ['system-ui', 'Georgia', 'monospace', 'cursive'].map((family, index) =>
      element({ selector: `p.${index}`, ownText: 'text', styles: { fontFamily: family } }),
    )
    expect(rules(analyzeSnapshot(snapshot({ elements }), context))).toContain('consistency.fontFamily')
  })
})

describe('interaction rules', () => {
  it('flags sub-44px targets', () => {
    const button = element({ tag: 'button', selector: 'button.small', interactive: true, rect: { x: 0, y: 0, width: 40, height: 20 } })
    expect(rules(analyzeSnapshot(snapshot({ elements: [button] }), context))).toContain('interaction.smallTarget')
  })

  it('applies the touch minimum only on a narrow viewport', () => {
    const row = element({ tag: 'button', selector: 'button.row', interactive: true, rect: { x: 0, y: 0, width: 260, height: 36 } })
    const wide = analyzeSnapshot(snapshot({ elements: [row] }), context)
    expect(rules(wide)).not.toContain('interaction.smallTarget')
    const narrow = analyzeSnapshot(snapshot({ viewport: { width: 390, height: 844 }, elements: [row] }), context)
    expect(rules(narrow)).toContain('interaction.smallTarget')
  })

  it('reports suppressed focus outlines once', () => {
    const button = element({ tag: 'button', interactive: true })
    const findings = analyzeSnapshot(snapshot({ elements: [button], outlineSuppressedSelectors: ['button:focus'] }), context)
    expect(rules(findings)).toContain('interaction.focusSuppressed')
    expect(findings.filter(item => item.rule === 'interaction.focusSuppressed')).toHaveLength(1)
  })
})

describe('responsive rules', () => {
  it('flags horizontal overflow and names offenders', () => {
    const wide = element({ selector: 'div.wide', rect: { x: 0, y: 0, width: 1700, height: 20 } })
    const findings = analyzeSnapshot(snapshot({ elements: [wide], scrollWidth: 1700 }), context)
    const finding = findings.find(item => item.rule === 'responsive.horizontalOverflow')
    expect(finding?.detail).toContain('div.wide')
  })

  it('flags a missing viewport declaration', () => {
    expect(rules(analyzeSnapshot(snapshot({ hasViewportMeta: false }), context))).toContain('responsive.missingViewportMeta')
  })

  it('flags controls a non-scrolling panel clips out of reach', () => {
    const nav = element({
      tag: 'button',
      selector: 'button.nav.skills',
      name: 'Skills',
      interactive: true,
      rect: { x: 387, y: 60, width: 108, height: 40 },
    })
    const findings = analyzeSnapshot(snapshot({ viewport: { width: 390, height: 844 }, scrollWidth: 390, elements: [nav] }), context)
    expect(findings.find(item => item.rule === 'responsive.offscreenContent')?.detail).toContain('button.nav.skills')
  })

  it('stays quiet when the document scrolls to the content', () => {
    const nav = element({
      tag: 'button',
      selector: 'button.nav.skills',
      name: 'Skills',
      interactive: true,
      rect: { x: 387, y: 60, width: 108, height: 40 },
    })
    const findings = analyzeSnapshot(snapshot({ viewport: { width: 390, height: 844 }, scrollWidth: 1020, elements: [nav] }), context)
    expect(rules(findings)).not.toContain('responsive.offscreenContent')
  })
})

describe('media rules', () => {
  it('flags an image that finished loading with no pixels', () => {
    const findings = analyzeSnapshot(snapshot({
      images: [{ selector: 'img.chart', alt: 'chart', src: 'missing.png', naturalWidth: 0, naturalHeight: 0, complete: true }],
    }), context)
    expect(rules(findings)).toContain('media.brokenImage')
  })

  it('treats an empty alt attribute as deliberate decoration', () => {
    const findings = analyzeSnapshot(snapshot({
      images: [{ selector: 'img.deco', alt: '', src: 'dot.png', naturalWidth: 1, naturalHeight: 1, complete: true }],
    }), context)
    expect(rules(findings)).not.toContain('media.missingAlt')
  })
})

describe('form rules', () => {
  it('flags placeholder-only inputs', () => {
    const input = element({ tag: 'input', selector: 'input#email', attrs: { id: 'email', placeholder: 'you@example.com' } })
    expect(rules(analyzeSnapshot(snapshot({ elements: [input] }), context))).toContain('forms.placeholderOnlyLabel')
  })

  it('accepts an input named by an associated label', () => {
    const label = element({ tag: 'label', selector: 'label', attrs: { for: 'email' }, ownText: 'Email' })
    const input = element({ tag: 'input', selector: 'input#email', attrs: { id: 'email', placeholder: 'you@example.com' } })
    expect(rules(analyzeSnapshot(snapshot({ elements: [label, input] }), context))).not.toContain('forms.placeholderOnlyLabel')
  })

  it('flags a label pointing at nothing', () => {
    const label = element({ tag: 'label', selector: 'label.orphan', attrs: { for: 'gone' } })
    expect(rules(analyzeSnapshot(snapshot({ elements: [label] }), context))).toContain('forms.labelWithoutControl')
  })
})

describe('hierarchy rules', () => {
  it('flags three primary actions but not two', () => {
    const make = (id: string): ElementSnapshot => element({
      tag: 'button',
      selector: `button#${id}`,
      role: 'button',
      interactive: true,
      attrs: { id, class: 'btn-primary' },
    })
    const two = analyzeSnapshot(snapshot({ elements: [make('a'), make('b')] }), context)
    expect(rules(two)).not.toContain('visual-hierarchy.multiplePrimaries')
    const three = analyzeSnapshot(snapshot({ elements: [make('a'), make('b'), make('c')] }), context)
    expect(rules(three)).toContain('visual-hierarchy.multiplePrimaries')
  })

  it('flags skipped heading levels', () => {
    const findings = analyzeSnapshot(snapshot({ headings: [{ level: 1, text: 'Title' }, { level: 4, text: 'Section' }] }), context)
    expect(findings.find(item => item.rule === 'content.headingOrder')?.title).toContain('h1 to h4')
  })
})

describe('spacing rule', () => {
  it('only inspects authored padding and gaps', () => {
    const plain = element({ ownText: 'text', styles: { marginTop: '11px' } })
    expect(rules(analyzeSnapshot(snapshot({ elements: [plain] }), context))).not.toContain('spacing.offScale')

    const styled = [0, 1, 2, 3].map(index => element({
      selector: `div.card${index}`,
      attrs: { class: `card${index}` },
      styles: { paddingTop: '7px' },
    }))
    expect(rules(analyzeSnapshot(snapshot({ elements: styled }), context))).toContain('spacing.offScale')
  })
})

describe('rule registry', () => {
  it('exposes every rule exactly once', () => {
    const ids = ruleIds()
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain('contrast.insufficient')
  })
})
