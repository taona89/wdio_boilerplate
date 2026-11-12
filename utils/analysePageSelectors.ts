/**
 * DOM selector analyser: opens a page, optionally logs in and clicks through a menu path, captures the
 * DOM and writes a selector map — CSS and XPath suggestions for every interactive element — to JSON.
 * Every suggestion is checked against the live page and labelled with how many elements it matches,
 * so you can pick one that is unique (matches: 1).
 *
 * Run it with `npm run analyse` (features/tools/analyse-page.feature). Settings are environment variables:
 *   ANALYSE_URL   Page to open                         (default: BASE_URL)
 *   ANALYSE_USER  Log in as this user before capturing (default: don't log in)
 *   ANALYSE_PASS  Password for ANALYSE_USER
 *   ANALYSE_NAV   ">" separated texts to click before capturing, e.g. "Sauce Labs Backpack > Add to cart"
 *   ANALYSE_OUT   Output JSON file                     (default: screenshots/maintenance/selector-map-<timestamp>.json)
 *
 * PowerShell examples:
 *   npm run analyse
 *   $env:ANALYSE_USER="standard_user"; $env:ANALYSE_PASS="secret_sauce"; npm run analyse
 *   $env:ANALYSE_USER="standard_user"; $env:ANALYSE_PASS="secret_sauce"; $env:ANALYSE_NAV="Sauce Labs Backpack"; npm run analyse
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { browser } from '@wdio/globals'
import LoginPage from '../pages/LoginPage.js'
import { scrubDom, suggestSelectors, xpathLiteral, type SelectorSource, type SelectorSuggestion } from './domAnalyser.js'

/** Apps that render inside an iframe are captured from that iframe. TinyMCE editor iframes (id "...ifr") are ignored. */
const APP_IFRAME = 'iframe:not([id*="ifr"])'

export interface AnalyseSettings {
    url: string
    username: string
    password: string
    navPath: string
    outFile: string
}

export function analyseSettingsFromEnv(): AnalyseSettings {
    return {
        url: process.env.ANALYSE_URL || '/', // "/" = the configured baseUrl
        username: process.env.ANALYSE_USER ?? '',
        password: process.env.ANALYSE_PASS ?? '',
        navPath: process.env.ANALYSE_NAV ?? '',
        outFile: process.env.ANALYSE_OUT ?? '',
    }
}

export interface PageCapture {
    url: string
    capturedFrom: 'main app iframe' | 'main document'
    html: string
}

export interface CheckedSelector {
    selector: string
    /** Elements it matches on the live page; -1 when the selector is invalid */
    matches: number
    /** Position of the first match among all elements on the page (-1 when none), to compare selectors */
    firstMatchIndex: number
}

export interface SelectorMapEntry {
    element: string
    source: SelectorSource
    suggestions: CheckedSelector[]
}

async function waitForPageToSettle(b: WebdriverIO.Browser): Promise<void> {
    await b.waitUntil(async () => (await b.execute(() => document.readyState)) === 'complete', {
        timeout: 30000,
        timeoutMsg: 'Page did not finish loading',
    })
    await b.pause(500)
}

export async function openPage(url: string, b: WebdriverIO.Browser = browser): Promise<void> {
    await b.url(url)
    await waitForPageToSettle(b)
}

/** Logs in with the project's LoginPage (and its self-healing selectors). */
export async function login(username: string, password: string): Promise<void> {
    await LoginPage.login(username, password)
    await waitForPageToSettle(browser)
}

/** Clicks each ">" separated text in turn, inside the app iframe when there is one. */
export async function followMenuPath(navPath: string, b: WebdriverIO.Browser = browser): Promise<void> {
    const steps = navPath.split('>').map(step => step.trim()).filter(Boolean)
    for (const step of steps) {
        const text = xpathLiteral(step)
        const xpath = `//*[self::a or self::span or self::div or self::li or self::button][normalize-space(text())=${text} or normalize-space()=${text}]`
        const iframe = await b.$(APP_IFRAME)
        if (await iframe.isExisting()) await b.switchFrame(iframe)
        try {
            const firstDisplayed = async () => {
                for (const candidate of await b.$$(xpath)) {
                    if (await candidate.isDisplayed()) return candidate
                }
                return undefined
            }
            await b.waitUntil(async () => Boolean(await firstDisplayed()), {
                timeout: 10000,
                timeoutMsg: `Menu path: no displayed element with the text "${step}"`,
            })
            const target = await firstDisplayed()
            if (!target) throw new Error(`Menu path: "${step}" disappeared before it could be clicked`)
            await target.scrollIntoView()
            await target.click()
        } finally {
            await b.switchFrame(null)
        }
        await waitForPageToSettle(b)
    }
}

/** Captures the DOM of the app iframe when there is one, otherwise of the whole document. */
export async function capturePageDom(b: WebdriverIO.Browser = browser): Promise<PageCapture> {
    const url = await b.getUrl()
    const iframe = await b.$(APP_IFRAME)
    if (await iframe.isExisting()) {
        await b.switchFrame(iframe)
        try {
            return { url, capturedFrom: 'main app iframe', html: await b.execute(() => document.body.outerHTML) }
        } finally {
            await b.switchFrame(null)
        }
    }
    return { url, capturedFrom: 'main document', html: await b.execute(() => document.documentElement.outerHTML) }
}

/** Runs every suggested selector against the live page and records how many elements it matches. */
export async function checkSelectors(
    suggestions: SelectorSuggestion[],
    capturedFrom: PageCapture['capturedFrom'],
    b: WebdriverIO.Browser = browser,
): Promise<SelectorMapEntry[]> {
    const selectors = [...new Set(suggestions.flatMap(s => s.suggestions))]
    const inFrame = capturedFrom === 'main app iframe'
    if (inFrame) await b.switchFrame(await b.$(APP_IFRAME))
    let counts: number[][]
    try {
        counts = await b.execute((sels: string[]) => {
            const all = Array.from(document.getElementsByTagName('*'))
            return sels.map((sel) => {
                try {
                    let nodes: Node[] = []
                    if (sel.startsWith('/') || sel.startsWith('(')) {
                        const snapshot = document.evaluate(sel, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)
                        for (let i = 0; i < snapshot.snapshotLength; i++) nodes.push(snapshot.snapshotItem(i) as Node)
                    } else {
                        nodes = Array.from(document.querySelectorAll(sel))
                    }
                    return [nodes.length, nodes.length ? all.indexOf(nodes[0] as Element) : -1]
                } catch {
                    return [-1, -1]
                }
            })
        }, selectors)
    } finally {
        if (inFrame) await b.switchFrame(null)
    }

    const bySelector = new Map(selectors.map((selector, i) => [selector, counts[i]]))
    return suggestions.map(s => ({
        element: s.element,
        source: s.source,
        suggestions: s.suggestions.map(selector => {
            const [matches, firstMatchIndex] = bySelector.get(selector) ?? [-1, -1]
            return { selector, matches, firstMatchIndex }
        }),
    }))
}

/** Capture → scrub → suggest → check, for the page currently open. */
export async function analyseCurrentPage(b: WebdriverIO.Browser = browser): Promise<{ capture: PageCapture; scrubbed: string; entries: SelectorMapEntry[] }> {
    const capture = await capturePageDom(b)
    const scrubbed = scrubDom(capture.html)
    const entries = await checkSelectors(suggestSelectors(scrubbed), capture.capturedFrom, b)
    return { capture, scrubbed, entries }
}

/** Writes the selector map as JSON and returns the file path. */
export function writeSelectorMap(capture: PageCapture, entries: SelectorMapEntry[], outFile = ''): string {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
    const outPath = outFile || join(process.cwd(), 'screenshots', 'maintenance', `selector-map-${timestamp}.json`)
    mkdirSync(dirname(outPath), { recursive: true })
    const map = {
        url: capture.url,
        capturedFrom: capture.capturedFrom,
        capturedAt: new Date().toISOString(),
        elements: entries.map(entry => ({
            element: entry.element,
            source: entry.source,
            suggestions: entry.suggestions.map(({ selector, matches }) => ({ selector, matches })),
        })),
    }
    writeFileSync(outPath, JSON.stringify(map, null, 2))
    return outPath
}

/** One line per element with its first unique selector, for the console. */
export function summariseSelectorMap(entries: SelectorMapEntry[]): string[] {
    return entries.map(entry => {
        const best = entry.suggestions.find(s => s.matches === 1)
        return best
            ? `  ${entry.element.padEnd(40)} ${best.selector}`
            : `  ${entry.element.padEnd(40)} (no unique selector) ${entry.suggestions[0]?.selector} matches ${entry.suggestions[0]?.matches}`
    })
}
