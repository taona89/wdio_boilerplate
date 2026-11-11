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

export type SelectorSource = 'standard' | 'dojo-widget' | 'dojo-attach-point'

export interface SelectorSuggestion {
    element: string
    suggestions: string[]
    source: SelectorSource
}

/**
 * Scrubs sensitive/heavy content from raw DOM HTML before saving to disk.
 * Removes: scripts, styles, base64 images.
 *
 * @param rawHtml  Full outerHTML from browser.execute()
 * @returns        Scrubbed HTML safe to write to disk
 */
function scrubDom(rawHtml: string): string {
    return rawHtml
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/data:image\/[^"';]*/gi, '[BASE64_IMG_REMOVED]')
}

/**
 * Parses scrubbed HTML and suggests stable CSS/XPath selectors for
 * interactive elements. Covers standard attributes, Dojo (widgetid,
 * data-dojo-attach-point) and MUI (aria-label, data-testid).
 * Filters out known system UI elements that are always present.
 */
function suggestSelectors(scrubbedHtml: string): SelectorSuggestion[] {
    let doc: Document
    try {
        const dom = new JSDOM(scrubbedHtml)
        doc = dom.window.document
    } catch {
        return []
    }

    const results: SelectorSuggestion[] = []
    const seen = new Set<string>()

    function addResult(identity: string, suggestions: string[], source: SelectorSource): void {
        const key = identity + suggestions[0]
        if (seen.has(key) || suggestions.length === 0) return
        seen.add(key)
        results.push({ element: identity, suggestions, source })
    }

    function isSystemUI(el: Element): boolean {
        const id = el.getAttribute('id') ?? ''
        const cls = el.getAttribute('class') ?? ''
        if (SYSTEM_ID_BLOCKLIST.some(b => id.includes(b))) return true
        if (SYSTEM_CLASS_BLOCKLIST.some(b => cls.includes(b))) return true
        return false
    }

    // --- 1. Standard interactive elements ---
    const interactiveSelector = 'input:not([type="hidden"]), button, select, textarea, [role="button"], [role="combobox"]'
    doc.querySelectorAll(interactiveSelector).forEach(el => {
        if (isSystemUI(el)) return

        const suggestions: string[] = []
        const tag = el.tagName.toLowerCase()
        const id = el.getAttribute('id')
        const name = el.getAttribute('name')
        const testId = el.getAttribute('data-testid')
        const ariaLabel = el.getAttribute('aria-label')
        const placeholder = el.getAttribute('placeholder')
        const title = el.getAttribute('title')
        const role = el.getAttribute('role')

        if (testId)     suggestions.push(`[data-testid="${testId}"]`)
        if (ariaLabel)  suggestions.push(`[aria-label="${ariaLabel}"]`)
        if (id && !/^\d/.test(id) && !id.startsWith('mui-')) suggestions.push(`#${id}`)
        if (name)       suggestions.push(`${tag}[name="${name}"]`)
        if (placeholder) suggestions.push(`${tag}[placeholder="${placeholder}"]`)
        if (title)      suggestions.push(`${tag}[title="${title}"]`)

        // Label-text XPath (stable even without id)
        const labelEl = id ? doc.querySelector(`label[for="${id}"]`) : null
        const labelText = labelEl?.textContent?.trim()
        if (labelText) {
            suggestions.push(`//label[normalize-space()='${labelText}']//following::${tag}[1]`)
        }

        // Text-content fallback for buttons with no stable attributes (e.g. MUI action buttons)
        const isButton = tag === 'button' || role === 'button'
        if (isButton && suggestions.length === 0) {
            const text = el.textContent?.trim().replace(/\s+/g, ' ')
            if (text && text.length <= 60) {
                suggestions.push(`//button[normalize-space()='${text}']`)
                suggestions.push(`//button[contains(.,'${text}')]`)
                // MUI-specific: look for the label div inside the button
                const muiLabel = el.querySelector('[class*="MuiButton-label"]')
                if (muiLabel) {
                    suggestions.push(`//button//*[contains(@class,'MuiButton-label')][contains(.,'${text}')]//ancestor::button`)
                }
            }
        }

        const identity = ariaLabel || name || testId || (id && !id.startsWith('mui-') ? id : null)
            || placeholder || title || (role ? `[role=${role}]` : tag)

        addResult(identity, suggestions, 'standard')
    })

    // --- 2. Dojo widgets (widgetid attribute) ---
    doc.querySelectorAll('[widgetid]').forEach(widget => {
        if (isSystemUI(widget)) return

        const widgetId = widget.getAttribute('widgetid')
        if (!widgetId) return

        const suggestions: string[] = []
        suggestions.push(`//*[@widgetid='${widgetId}']`)
        suggestions.push(`[widgetid="${widgetId}"]`)

        // If the widget contains an input with data-dojo-attach-point, surface that too
        const innerInput = widget.querySelector('[data-dojo-attach-point]')
        if (innerInput) {
            const attachPoint = innerInput.getAttribute('data-dojo-attach-point')
            suggestions.push(`//*[@widgetid='${widgetId}']//${innerInput.tagName.toLowerCase()}[@data-dojo-attach-point='${attachPoint}']`)
        }

        // Try to find an associated label via aria-labelledby or nearby span
        const labelledBy = widget.getAttribute('aria-labelledby')
        const labelEl = labelledBy ? doc.getElementById(labelledBy) : null
        const labelText = labelEl?.textContent?.trim()
        if (labelText) {
            suggestions.push(`//span[normalize-space()='${labelText}']//..//..//..//*[@widgetid]`)
        }

        addResult(`Dojo:${widgetId}`, suggestions, 'dojo-widget')
    })

    // --- 3. Dojo attach-point inputs (inside or outside a widgetid container) ---
    doc.querySelectorAll('[data-dojo-attach-point]').forEach(el => {
        if (isSystemUI(el)) return
        if (!['input', 'textarea', 'select'].includes(el.tagName.toLowerCase())) return

        const attachPoint = el.getAttribute('data-dojo-attach-point')
        const tag = el.tagName.toLowerCase()
        const suggestions = [
            `${tag}[data-dojo-attach-point='${attachPoint}']`,
            `//${tag}[@data-dojo-attach-point='${attachPoint}']`,
        ]

        // Walk up to find a labeled ancestor
        let ancestor = el.parentElement
        while (ancestor && !ancestor.getAttribute('widgetid')) ancestor = ancestor.parentElement
        if (ancestor) {
            const wid = ancestor.getAttribute('widgetid')
            suggestions.push(`//*[@widgetid='${wid}']//${tag}[@data-dojo-attach-point='${attachPoint}']`)
        }

        addResult(`dojo-attach:${attachPoint}`, suggestions, 'dojo-attach-point')
    })

    return results
}

export { scrubDom, suggestSelectors }
