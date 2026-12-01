/**
 * In-page UI snapshot collector.
 *
 * Chrome evaluates this source as text, so it is kept as a plain string rather
 * than a stringified TypeScript function: a transpiler may inject helper calls
 * into a function body, and those helpers do not exist in the page.
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

/**
 * Standalone collector declaration evaluated inside the browser target.
 */
export const PAGE_SNAPSHOT_SOURCE = `
function collectUiSnapshot() {
  var styleKeys = [
    'color', 'backgroundColor', 'fontSize', 'fontFamily', 'fontWeight', 'lineHeight',
    'letterSpacing', 'borderRadius', 'paddingTop', 'paddingRight', 'paddingBottom',
    'paddingLeft', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft',
    'columnGap', 'rowGap', 'display', 'visibility', 'opacity', 'whiteSpace',
    'textAlign', 'cursor'
  ]
  var attributeKeys = [
    'id', 'class', 'type', 'name', 'placeholder', 'alt', 'href', 'for', 'role',
    'tabindex', 'disabled', 'required', 'aria-label', 'aria-labelledby', 'autocomplete'
  ]
  var interactiveRoles = {
    button: true, link: true, checkbox: true, radio: true, switch: true, tab: true,
    option: true, menuitem: true, textbox: true, combobox: true, slider: true,
    spinbutton: true, searchbox: true
  }
  var maxElements = 700

  function parseColor(value) {
    var trimmed = value.trim().toLowerCase()
    var hex = /^#([0-9a-f]{3,8})$/.exec(trimmed)
    if (hex !== null) {
      var digits = hex[1] || ''
      var expanded = digits.length === 3 || digits.length === 4
        ? digits.split('').map(function (char) { return char + char }).join('')
        : digits
      if (expanded.length !== 6 && expanded.length !== 8) return undefined
      return {
        r: parseInt(expanded.slice(0, 2), 16),
        g: parseInt(expanded.slice(2, 4), 16),
        b: parseInt(expanded.slice(4, 6), 16),
        a: expanded.length === 8 ? parseInt(expanded.slice(6, 8), 16) / 255 : 1
      }
    }
    var match = /^rgba?\\(([^)]+)\\)$/.exec(trimmed)
    if (match === null) return undefined
    var parts = (match[1] || '').split(/[\\s,/]+/).filter(function (part) { return part.length > 0 })
    var channels = parts.slice(0, 3).map(function (part) {
      return part.endsWith('%') ? parseFloat(part) * 2.55 : Number(part)
    })
    if (channels.some(function (channel) { return !isFinite(channel) })) return undefined
    var alpha = parts.length > 3 ? parseFloat(parts[3] || '1') : 1
    return { r: channels[0] || 0, g: channels[1] || 0, b: channels[2] || 0, a: isFinite(alpha) ? alpha : 1 }
  }

  function keyToCss(key) {
    return key.replace(/[A-Z]/g, function (letter) { return '-' + letter.toLowerCase() })
  }

  function resolvedBackground(element) {
    var node = element
    while (node !== null) {
      var css = getComputedStyle(node).backgroundColor
      var color = parseColor(css)
      if (color !== undefined && color.a > 0.1) return css
      node = node.parentElement
    }
    var rootCss = getComputedStyle(document.documentElement).backgroundColor
    var rootColor = parseColor(rootCss)
    if (rootColor !== undefined && rootColor.a > 0.1) return rootCss
    return undefined
  }

  function escapeIdentifier(value) {
    if (globalThis.CSS && globalThis.CSS.escape) return globalThis.CSS.escape(value)
    return value.replace(/([^a-zA-Z0-9_-])/g, '\\\\$1')
  }

  function describe(element) {
    var tag = element.tagName.toLowerCase()
    var id = element.getAttribute('id')
    var classes = Array.from(element.classList).slice(0, 2)
    var suffix = classes.map(function (name) { return '.' + escapeIdentifier(name) }).join('')
    if (id !== null && id.length > 0) return tag + '#' + escapeIdentifier(id) + suffix
    if (suffix.length > 0) return tag + suffix
    var parent = element.parentElement
    if (parent !== null) {
      var sameTag = Array.from(parent.children).filter(function (child) { return child.tagName === element.tagName })
      if (sameTag.length > 1) return tag + ':nth-of-type(' + (sameTag.indexOf(element) + 1) + ')'
    }
    return tag
  }

  function accessibleName(element) {
    var explicit = element.getAttribute('aria-label')
    if (explicit !== null && explicit.trim().length > 0) return explicit.trim()
    var labelledby = element.getAttribute('aria-labelledby')
    if (labelledby !== null) {
      var joined = labelledby.split(/\\s+/).map(function (id) {
        var owner = document.getElementById(id)
        return owner === null ? '' : (owner.textContent || '')
      }).join(' ').replace(/\\s+/g, ' ').trim()
      if (joined.length > 0) return joined
    }
    var tag = element.tagName.toLowerCase()
    if (tag === 'img') return element.getAttribute('alt') || undefined
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      var id = element.getAttribute('id')
      if (id !== null && id.length > 0) {
        var label = document.querySelector('label[for="' + escapeIdentifier(id) + '"]')
        var text = label === null ? undefined : (label.textContent || '').replace(/\\s+/g, ' ').trim()
        if (text !== undefined && text.length > 0) return text
      }
      var wrapper = element.closest('label')
      var wrapperText = wrapper === null ? undefined : (wrapper.textContent || '').replace(/\\s+/g, ' ').trim()
      if (wrapperText !== undefined && wrapperText.length > 0) return wrapperText
      var placeholder = element.getAttribute('placeholder')
      if (placeholder !== null && placeholder.trim().length > 0) return placeholder.trim()
      var type = element.getAttribute('type')
      if (type === 'button' || type === 'submit') return element.getAttribute('value') || undefined
    }
    var own = (element.textContent || '').replace(/\\s+/g, ' ').trim()
    if (own.length > 0) return own.slice(0, 120)
    return element.getAttribute('title') || undefined
  }

  function isInteractive(element) {
    var tag = element.tagName.toLowerCase()
    if (['a', 'button', 'input', 'select', 'textarea', 'summary'].indexOf(tag) !== -1) return true
    var role = element.getAttribute('role')
    if (role !== null && interactiveRoles[role.toLowerCase()] === true) return true
    // A heading carries tabindex for focus management, not to become a target.
    if (/^h[1-6]$/.test(tag)) return false
    return element.hasAttribute('tabindex') || element.hasAttribute('onclick')
  }

  function implicitRole(element) {
    var tag = element.tagName.toLowerCase()
    if (tag === 'button') return 'button'
    if (tag === 'a') return element.hasAttribute('href') ? 'link' : undefined
    if (tag === 'input') {
      var type = (element.getAttribute('type') || 'text').toLowerCase()
      if (type === 'checkbox') return 'checkbox'
      if (type === 'radio') return 'radio'
      if (type === 'submit' || type === 'button') return 'button'
      return 'textbox'
    }
    if (tag === 'select') return 'combobox'
    if (tag === 'textarea') return 'textbox'
    if (tag === 'nav') return 'navigation'
    if (tag === 'main') return 'main'
    if (tag === 'header') return 'banner'
    if (tag === 'footer') return 'contentinfo'
    return undefined
  }

  var elements = []
  var images = []
  var headings = []
  var outlineSuppressed = []
  var all = Array.from(document.querySelectorAll('*'))
  // Unpainted nodes carry no observable UI: head metadata, display:none
  // subtrees, and SVG sprite definitions all measure zero. Counting them
  // against the element budget pushes the real interface out of the snapshot.
  var painted = []
  for (var scan = 0; scan < all.length; scan += 1) {
    var candidate = all[scan]
    if (candidate === undefined) continue
    var box = candidate.getBoundingClientRect()
    if (box.width <= 0 && box.height <= 0) continue
    painted.push(candidate)
  }
  var limit = Math.min(painted.length, maxElements)

  for (var index = 0; index < limit; index += 1) {
    var element = painted[index]
    if (element === undefined) continue
    var style = getComputedStyle(element)
    var rect = element.getBoundingClientRect()
    var styles = {}
    for (var keyIndex = 0; keyIndex < styleKeys.length; keyIndex += 1) {
      styles[styleKeys[keyIndex]] = style.getPropertyValue(keyToCss(styleKeys[keyIndex]))
    }
    var background = resolvedBackground(element)
    if (background !== undefined) styles['resolvedBackground'] = background
    var attrs = {}
    for (var attrIndex = 0; attrIndex < attributeKeys.length; attrIndex += 1) {
      var attribute = attributeKeys[attrIndex]
      var value = element.getAttribute(attribute)
      if (value !== null) attrs[attribute] = value
    }
    var text = (element.textContent || '').replace(/\\s+/g, ' ').trim()
    var own = ''
    var childNodes = Array.from(element.childNodes)
    for (var nodeIndex = 0; nodeIndex < childNodes.length; nodeIndex += 1) {
      if (childNodes[nodeIndex].nodeType === Node.TEXT_NODE) own += childNodes[nodeIndex].nodeValue || ''
    }
    var ownText = own.replace(/\\s+/g, ' ').trim()
    elements.push({
      tag: element.tagName.toLowerCase(),
      selector: describe(element),
      role: element.getAttribute('role') || implicitRole(element),
      name: accessibleName(element),
      rect: {
        x: Math.round(rect.x), y: Math.round(rect.y),
        width: Math.round(rect.width), height: Math.round(rect.height)
      },
      styles: styles,
      interactive: isInteractive(element),
      text: text.length > 0 ? text.slice(0, 120) : undefined,
      ownText: ownText.length > 0 ? ownText.slice(0, 120) : undefined,
      attrs: attrs
    })
    var tag = element.tagName.toLowerCase()
    if (tag === 'img') {
      images.push({
        selector: describe(element),
        alt: element.getAttribute('alt') ?? undefined,
        src: element.currentSrc || element.src || undefined,
        naturalWidth: element.naturalWidth,
        naturalHeight: element.naturalHeight,
        complete: element.complete
      })
    }
    if (/^h[1-6]$/.test(tag)) headings.push({ level: Number(tag.charAt(1)), text: text.slice(0, 120) })
  }

  var sheets = Array.from(document.styleSheets)
  for (var sheetIndex = 0; sheetIndex < sheets.length; sheetIndex += 1) {
    var rules
    try {
      rules = sheets[sheetIndex].cssRules
    } catch (error) {
      continue
    }
    var list = Array.from(rules)
    for (var ruleIndex = 0; ruleIndex < list.length; ruleIndex += 1) {
      var rule = list[ruleIndex]
      if (!(rule instanceof CSSStyleRule)) continue
      var outline = rule.style.getPropertyValue('outline')
      var outlineStyle = rule.style.getPropertyValue('outline-style')
      var outlineWidth = rule.style.getPropertyValue('outline-width')
      var suppressed = outline.indexOf('none') !== -1
        || outlineStyle === 'none'
        || (outlineWidth === '0px' && outline !== '')
      if (suppressed && rule.selectorText !== undefined && outlineSuppressed.indexOf(rule.selectorText) === -1) {
        outlineSuppressed.push(rule.selectorText)
      }
    }
  }

  return {
    url: location.href,
    title: document.title,
    lang: document.documentElement.getAttribute('lang') || undefined,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    hasViewportMeta: document.querySelector('meta[name="viewport"]') !== null,
    outlineSuppressedSelectors: outlineSuppressed,
    elements: elements,
    images: images,
    headings: headings
  }
}
`

/**
 * Source text evaluated in the page.
 * @returns the collector declaration.
 */
export function collectorSource(): string {
  return PAGE_SNAPSHOT_SOURCE
}

/**
 * Expression that runs the collector and returns its value.
 * @returns a callable expression for `Runtime.evaluate`.
 */
export function collectorExpression(): string {
  return '(' + PAGE_SNAPSHOT_SOURCE + ')()'
}
