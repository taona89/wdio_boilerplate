/**
 * Interactive DOM recorder for test authoring. Run with `npm run record`.
 *
 * Opens Chrome on ANALYSE_URL (default: BASE_URL), logs in when ANALYSE_USER is set, then records
 * while you browse manually:
 *   - a selector map for every page you visit (selectors-<page>.json, same format as `npm run analyse`)
 *   - any text you highlight, with a selector and a ready-to-use assertion (selections.json)
 * Everything goes to screenshots/maintenance/session-<timestamp>/. Press Ctrl+C to end the session.
 *
 * PowerShell examples:
 *   npm run record
 *   $env:ANALYSE_USER="standard_user"; $env:ANALYSE_PASS="secret_sauce"; npm run record
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { remote } from 'webdriverio'
import config from './config.js'
import { loginSelectors } from '../pages/LoginPage.js'
import { analyseCurrentPage, writeSelectorMap } from './analysePageSelectors.js'
import { cssIdSelector, cssString, xpathLiteral } from './domAnalyser.js'

/** Event pushed into window.__recorder.events by the injected script. */
export interface RecorderEvent {
    type: 'selection'
    text: string
    tag: string
    id: string
    name: string
    /** The test-hook attribute found on the element (e.g. "data-test") and its value */
    testAttr: string
    testId: string
}

/** A highlighted-text capture written to selections.json. */
export interface TextSelection {
    text: string
    element: string
    tag: string
    url: string
    assertion: string
}

// ─── Script injected into the page ───────────────────────────────────────────
// Registers a mouseup listener once, then returns (and clears) the queued selection events.
// Kept as a plain string so it reaches the browser exactly as written.
const RECORDER_SCRIPT = `
    if (!window.__recorder) {
        window.__recorder = { events: [] };
        document.addEventListener('mouseup', function () {
            var sel = window.getSelection();
            var text = sel ? sel.toString().replace(/[ \\t\\r\\n]+/g, ' ').trim() : '';
            if (!text || !sel.rangeCount) return;
            var node = sel.getRangeAt(0).commonAncestorContainer;
            var el = node.nodeType === 1 ? node : node.parentElement;
            if (!el) return;
            var hooks = ['data-testid', 'data-test', 'data-test-id', 'data-qa', 'data-cy'];
            var testAttr = '', testId = '';
            for (var i = 0; i < hooks.length; i++) {
                var value = el.getAttribute(hooks[i]);
                if (value) { testAttr = hooks[i]; testId = value; break; }
            }
            window.__recorder.events.push({
                type: 'selection',
                text: text,
                tag: el.tagName.toLowerCase(),
                id: el.getAttribute('id') || '',
                name: el.getAttribute('name') || '',
                testAttr: testAttr,
                testId: testId
            });
        });
    }
    return window.__recorder.events.splice(0);
`

const APP_IFRAME = 'iframe:not([id*="ifr"])'

/** Injects the recorder into the page (and the app iframe, if any) and returns the queued events. */
export async function injectAndDrain(b: WebdriverIO.Browser): Promise<RecorderEvent[]> {
    const events: RecorderEvent[] = []

    try {
        const outer = await b.execute(RECORDER_SCRIPT)
        if (Array.isArray(outer)) events.push(...(outer as RecorderEvent[]))
    } catch { /* page may be mid-navigation */ }

    try {
        const iframe = await b.$(APP_IFRAME)
        if (await iframe.isExisting()) {
            await b.switchFrame(iframe)
            try {
                const inner = await b.execute(RECORDER_SCRIPT)
                if (Array.isArray(inner)) events.push(...(inner as RecorderEvent[]))
            } finally {
                await b.switchFrame(null)
            }
        }
    } catch { /* iframe may not be ready */ }

    return events
}

/** Most stable selector for the element holding the highlighted text: test hook → id → name → its text. */
export function selectorForSelection(event: RecorderEvent): string {
    if (event.testId) return `[${event.testAttr}=${cssString(event.testId)}]`
    if (event.id && !/^\d/.test(event.id)) return cssIdSelector(event.id, event.tag)
    if (event.name) return `${event.tag}[name=${cssString(event.name)}]`
    // The innermost <tag> containing the text
    const text = xpathLiteral(event.text)
    return `//${event.tag}[contains(normalize-space(), ${text})][not(.//${event.tag}[contains(normalize-space(), ${text})])]`
}

export function toTextSelection(event: RecorderEvent, url: string): TextSelection {
    const element = selectorForSelection(event)
    return {
        text: event.text,
        element,
        tag: event.tag,
        url,
        // Ready-to-paste WebdriverIO assertion (strings are JSON-quoted, so quotes in selectors are safe)
        assertion: `await expect($(${JSON.stringify(element)})).toHaveText(expect.stringContaining(${JSON.stringify(event.text)}))`,
    }
}

/** Writes a selector map of the current page to <outDir>/selectors-<label>.json and returns its path. */
export async function captureDom(b: WebdriverIO.Browser, label: string, outDir: string): Promise<string> {
    const { capture, entries } = await analyseCurrentPage(b)
    const safeName = label.replace(/[^a-z0-9]/gi, '-').replace(/-+/g, '-').toLowerCase().slice(0, 80)
    return writeSelectorMap(capture, entries, join(outDir, `selectors-${safeName}.json`))
}

/** Standalone login (no test runner): the first matching selector from LoginPage's ranked lists. */
async function login(b: WebdriverIO.Browser, username: string, password: string): Promise<void> {
    const find = async (name: string, selectors: string[]): Promise<string> => {
        let match = ''
        await b.waitUntil(async () => {
            for (const selector of selectors) {
                if (await b.$(selector).isExisting()) { match = selector; return true }
            }
            return false
        }, { timeout: 15000, timeoutMsg: `[Recorder] Login: no ${name} found (${selectors.join(' | ')})` })
        return match
    }
    await b.$(await find('username field', loginSelectors.username)).setValue(username)
    await b.$(await find('password field', loginSelectors.password)).setValue(password)
    await b.$(await find('login button', loginSelectors.loginButton)).click()
    await b.pause(1000)
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
    const targetUrl = process.env.ANALYSE_URL || config.BaseUrl
    const username = process.env.ANALYSE_USER ?? ''
    const password = process.env.ANALYSE_PASS ?? ''

    const sessionTs = new Date().toISOString().replace(/[:.]/g, '-')
    const outDir = join(process.cwd(), 'screenshots', 'maintenance', `session-${sessionTs}`)
    mkdirSync(outDir, { recursive: true })

    const selections: TextSelection[] = []
    const capturedUrls = new Set<string>()

    const writeSummary = (): void => {
        if (selections.length > 0) {
            writeFileSync(join(outDir, 'selections.json'), JSON.stringify(selections, null, 2))
            console.log(`\n[Recorder] ${selections.length} text selections → selections.json`)
        }
        console.log(`[Recorder] Session saved to: ${outDir}`)
    }

    const capturePage = async (b: WebdriverIO.Browser, url: string): Promise<void> => {
        if (capturedUrls.has(url)) return
        capturedUrls.add(url)
        try {
            const path = await captureDom(b, url, outDir)
            console.log(`  [Recorder] Selector map → ${path}`)
        } catch (err) {
            console.log(`  [Recorder] Could not capture ${url}: ${err instanceof Error ? err.message : err}`)
        }
    }

    const browser = await remote({
        logLevel: 'warn',
        capabilities: {
            browserName: 'chrome',
            acceptInsecureCerts: true,
            'goog:chromeOptions': {
                prefs: {
                    'credentials_enable_service': false,
                    'profile.password_manager_leak_detection': false,
                    'safebrowsing.enabled': false,
                },
                args: [
                    '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
                    '--disable-infobars', '--disable-extensions',
                    '--ignore-certificate-errors',
                    '--window-size=1920,1080',
                ],
            },
        },
    })

    process.on('SIGINT', async () => {
        console.log('\n[Recorder] Stopping session...')
        writeSummary()
        await browser.deleteSession().catch(() => {})
        process.exit(0)
    })

    try {
        console.log(`\n[Recorder] Opening ${targetUrl}`)
        await browser.url(targetUrl)
        if (username) {
            console.log(`[Recorder] Logging in as "${username}"`)
            await login(browser, username, password)
        }

        let lastUrl = await browser.getUrl()
        await capturePage(browser, lastUrl)

        console.log('━'.repeat(60))
        console.log(' Navigate freely. The recorder is watching.')
        console.log(' Highlight any text to capture it for an assertion.')
        console.log(' Press Ctrl+C to end the session.')
        console.log('━'.repeat(60) + '\n')

        while (true) {
            await browser.pause(600)

            let currentUrl = lastUrl
            try { currentUrl = await browser.getUrl() } catch { continue }

            if (currentUrl !== lastUrl) {
                lastUrl = currentUrl
                console.log(`\n[Recorder] Page: ${currentUrl}`)
                await browser.pause(1500)
                await capturePage(browser, currentUrl)
            }

            for (const event of await injectAndDrain(browser)) {
                if (event.type !== 'selection') continue
                const selection = toTextSelection(event, currentUrl)
                console.log(`[Recorder] Selected: "${selection.text}"`)
                console.log(`           Element:  ${selection.element}`)
                console.log(`           ${selection.assertion}`)
                selections.push(selection)
                writeFileSync(join(outDir, 'selections.json'), JSON.stringify(selections, null, 2))
            }
        }
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        if (!message.includes('session deleted') && !message.includes('no such session') && !message.includes('no such window')) {
            console.error('[Recorder] Error:', message)
        }
        writeSummary()
        await browser.deleteSession().catch(() => {})
    }
}

// Start only when run directly (npm run record), not when imported by the feature tests
const entry = process.argv[1] ? resolve(process.argv[1]) : ''
const self = fileURLToPath(import.meta.url)
if (entry && (process.platform === 'win32' ? entry.toLowerCase() === self.toLowerCase() : entry === self)) {
    main().catch(err => {
        console.error('[Recorder] Fatal:', err instanceof Error ? err.message : err)
        process.exit(1)
    })
}
