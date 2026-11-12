import { JSDOM } from 'jsdom'

// System UI element IDs/classes that appear on every page — never useful for test selectors
const SYSTEM_ID_BLOCKLIST = [
    'autologout-select-options',
    'autologout-select',
]
const SYSTEM_CLASS_BLOCKLIST = [
    'dijitDialogCloseIcon',
    'dijitTooltipCloseIcon',
]

/** Attributes teams add specifically as test hooks, checked in this order. */
export const TEST_ID_ATTRIBUTES = ['data-testid', 'data-test', 'data-test-id', 'data-qa', 'data-cy']

const INTERACTIVE_SELECTOR = [
    'input:not([type="hidden"])', 'button', 'select', 'textarea', 'a[href]',
    '[role="button"]', '[role="link"]', '[role="combobox"]', '[role="checkbox"]', '[role="radio"]',
    '[role="tab"]', '[role="menuitem"]', '[role="switch"]', '[role="option"]',
].join(', ')

const BUTTON_LIKE_ROLES = ['button', 'link', 'tab', 'menuitem', 'option']

export type SelectorSource = 'standard' | 'test-id' | 'dojo-widget' | 'dojo-attach-point'

export interface SelectorSuggestion {
    element: string
    suggestions: string[]
    source: SelectorSource
}

// ─── Quoting helpers ─────────────────────────────────────────────────────────

/** CSS string literal, e.g. `"Say \"hi\""`. */
export function cssString(value: string): string {
    return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\a ') + '"'
}

/** `#id` when the id is a plain CSS identifier; otherwise `tag[id="..."]` (ids such as "first.name" or "a:b"). */
export function cssIdSelector(id: string, tag: string): string {
    return /^[A-Za-z_][\w-]*$/.test(id) ? `#${id}` : `${tag}[id=${cssString(id)}]`
}

/** XPath string literal that is valid for any text, including text containing both ' and ". */
export function xpathLiteral(value: string): string {
    if (!value.includes("'")) return `'${value}'`
    if (!value.includes('"')) return `"${value}"`
    return `concat('${value.split("'").join(`', "'", '`)}')`
}

export function isXPath(selector: string): boolean {
    return selector.startsWith('/') || selector.startsWith('(')
}

/** Collapses whitespace exactly like XPath normalize-space() (space, tab, CR, LF only — not &nbsp;). */
export function normalizeSpace(text: string | null | undefined): string {
    return (text ?? '').replace(/[ \t\r\n]+/g, ' ').trim()
}

/**
 * Scrubs heavy content from raw DOM HTML: scripts, styles and inline (data: URL) images.
 *
 * @param rawHtml  Full outerHTML from browser.execute()
 */
function scrubDom(rawHtml: string): string {
    return rawHtml
        .replace(/<script\b[\s\S]*?<\/script>/gi, '')
        .replace(/<style\b[\s\S]*?<\/style>/gi, '')
        // The whole data URL, including the ";base64,..." payload
        .replace(/data:image\/[^"')\s]*/gi, '[BASE64_IMG_REMOVED]')
}

/**
 * Parses scrubbed HTML and suggests selectors (CSS and XPath), most stable first, for:
 *  - interactive elements (inputs, buttons, selects, links, ARIA widgets)
 *  - any other element with a test hook (data-testid, data-test, data-qa, ...)
 *  - Dojo widgets (widgetid, data-dojo-attach-point)
 * Known system UI elements that appear on every page are skipped.
 * Suggestions are not checked here; see checkSelectors() in analysePageSelectors.ts.
 */
function suggestSelectors(scrubbedHtml: string): SelectorSuggestion[] {
    let doc: Document
    try {
        doc = new JSDOM(scrubbedHtml).window.document
    } catch {
        return []
    }

    const results: SelectorSuggestion[] = []
    const seen = new Set<string>()
    const handled = new Set<Element>()

    function addResult(el: Element, identity: string, suggestions: string[], source: SelectorSource): void {
        handled.add(el)
        const unique = [...new Set(suggestions)]
        if (unique.length === 0) return
        const key = identity + '\u0000' + unique[0]
        if (seen.has(key)) return
        seen.add(key)
        results.push({ element: identity, suggestions: unique, source })
    }

    function isSystemUI(el: Element): boolean {
        const id = el.getAttribute('id') ?? ''
        const cls = el.getAttribute('class') ?? ''
        if (SYSTEM_ID_BLOCKLIST.some(b => id.includes(b))) return true
        if (SYSTEM_CLASS_BLOCKLIST.some(b => cls.includes(b))) return true
        return false
    }

    function testIdOf(el: Element): { attr: string; value: string } | null {
        for (const attr of TEST_ID_ATTRIBUTES) {
            const value = el.getAttribute(attr)
            if (value) return { attr, value }
        }
        return null
    }

    function labelXPaths(el: Element, tag: string, id: string | null): string[] {
        const xpaths: string[] = []
        // <label for="id">Text</label> ... <input id="id">
        const forLabel = id ? Array.from(doc.querySelectorAll('label')).find(l => l.getAttribute('for') === id) : undefined
        const forText = normalizeSpace(forLabel?.textContent)
        if (forText) {
            xpaths.push(`//${tag}[@id=//label[normalize-space()=${xpathLiteral(forText)}]/@for]`)
        }
        // <label>Text <input></label>
        const wrapping = el.closest('label')
        const wrapText = normalizeSpace(wrapping?.textContent)
        if (wrapping && wrapText) {
            xpaths.push(`//label[normalize-space()=${xpathLiteral(wrapText)}]//${tag}`)
        }
        return xpaths
    }

    // --- 1. Interactive elements ---
    doc.querySelectorAll(INTERACTIVE_SELECTOR).forEach(el => {
        if (isSystemUI(el)) return

        const tag = el.tagName.toLowerCase()
        const id = el.getAttribute('id')
        const name = el.getAttribute('name')
        const ariaLabel = el.getAttribute('aria-label')
        const placeholder = el.getAttribute('placeholder')
        const title = el.getAttribute('title')
        const role = el.getAttribute('role')
        const type = (el.getAttribute('type') ?? '').toLowerCase()
        const value = el.getAttribute('value')
        const href = tag === 'a' ? el.getAttribute('href') : null
        const testId = testIdOf(el)
        const text = normalizeSpace(el.textContent)
        // Numeric and MUI ids are generated per render, so they are not stable
        const stableId = id && !/^\d/.test(id) && !id.startsWith('mui-') ? id : null
        const isButtonLike = tag === 'button' || tag === 'a' || BUTTON_LIKE_ROLES.includes(role ?? '')
        const isInputButton = tag === 'input' && ['submit', 'button', 'reset'].includes(type)

        const suggestions: string[] = []
        if (testId)      suggestions.push(`[${testId.attr}=${cssString(testId.value)}]`)
        if (stableId)    suggestions.push(cssIdSelector(stableId, tag))
        if (name)        suggestions.push(`${tag}[name=${cssString(name)}]`)
        if (ariaLabel)   suggestions.push(`${tag}[aria-label=${cssString(ariaLabel)}]`)
        if (placeholder) suggestions.push(`${tag}[placeholder=${cssString(placeholder)}]`)
        if (title)       suggestions.push(`${tag}[title=${cssString(title)}]`)
        if (href && href !== '#') suggestions.push(`a[href=${cssString(href)}]`)

        // XPath form of the most stable attribute
        if (testId)        suggestions.push(`//${tag}[@${testId.attr}=${xpathLiteral(testId.value)}]`)
        else if (stableId) suggestions.push(`//${tag}[@id=${xpathLiteral(stableId)}]`)
        else if (name)     suggestions.push(`//${tag}[@name=${xpathLiteral(name)}]`)

        suggestions.push(...labelXPaths(el, tag, id))

        // Visible text for buttons and links; the value for <input type="submit|button|reset">
        if (isButtonLike && text && text.length <= 60) {
            suggestions.push(`//${tag}[normalize-space()=${xpathLiteral(text)}]`)
        }
        if (isInputButton && value) {
            suggestions.push(`//input[@type=${xpathLiteral(type)}][@value=${xpathLiteral(value)}]`)
        }

        const identity = ariaLabel || name || testId?.value || stableId || placeholder || title
            || (isButtonLike && text ? `${tag} "${text.slice(0, 40)}"` : null)
            || (isInputButton && value ? `${tag} "${value}"` : null)
            || (role ? `[role=${role}]` : tag)

        addResult(el, identity, suggestions, 'standard')
    })

    // --- 2. Other elements with a test hook (titles, messages, containers) — useful for assertions ---
    doc.querySelectorAll(TEST_ID_ATTRIBUTES.map(attr => `[${attr}]`).join(', ')).forEach(el => {
        if (handled.has(el) || isSystemUI(el)) return
        const testId = testIdOf(el)
        if (!testId) return
        const tag = el.tagName.toLowerCase()
        addResult(el, testId.value, [
            `[${testId.attr}=${cssString(testId.value)}]`,
            `//${tag}[@${testId.attr}=${xpathLiteral(testId.value)}]`,
        ], 'test-id')
    })

    // --- 3. Dojo widgets (widgetid attribute) ---
    doc.querySelectorAll('[widgetid]').forEach(widget => {
        if (isSystemUI(widget)) return

        const widgetId = widget.getAttribute('widgetid')
        if (!widgetId) return

        // Selectors for the widget container itself. Inputs inside it (data-dojo-attach-point)
        // get their own entry in section 4, scoped to this widget.
        const suggestions = [
            `//*[@widgetid=${xpathLiteral(widgetId)}]`,
            `[widgetid=${cssString(widgetId)}]`,
        ]

        // The widget named by its label: aria-labelledby points at the label element's id
        const labelledBy = widget.getAttribute('aria-labelledby')
        const labelText = labelledBy && !/\s/.test(labelledBy) ? normalizeSpace(doc.getElementById(labelledBy)?.textContent) : ''
        if (labelText) {
            suggestions.push(`//*[@widgetid][@aria-labelledby=//*[normalize-space()=${xpathLiteral(labelText)}]/@id]`)
        }

        addResult(widget, `Dojo:${widgetId}`, suggestions, 'dojo-widget')
    })

    // --- 4. Dojo attach-point inputs (inside or outside a widgetid container) ---
    doc.querySelectorAll('[data-dojo-attach-point]').forEach(el => {
        if (isSystemUI(el)) return
        const tag = el.tagName.toLowerCase()
        if (!['input', 'textarea', 'select'].includes(tag)) return

        const attachPoint = el.getAttribute('data-dojo-attach-point') ?? ''
        const suggestions = [
            `${tag}[data-dojo-attach-point=${cssString(attachPoint)}]`,
            `//${tag}[@data-dojo-attach-point=${xpathLiteral(attachPoint)}]`,
        ]

        // Scope it to the enclosing widget
        let ancestor = el.parentElement
        while (ancestor && !ancestor.getAttribute('widgetid')) ancestor = ancestor.parentElement
        const widgetId = ancestor?.getAttribute('widgetid')
        if (widgetId) {
            suggestions.push(`//*[@widgetid=${xpathLiteral(widgetId)}]//${tag}[@data-dojo-attach-point=${xpathLiteral(attachPoint)}]`)
        }

        addResult(el, `dojo-attach:${attachPoint}`, suggestions, 'dojo-attach-point')
    })

    return results
}

export { scrubDom, suggestSelectors }
