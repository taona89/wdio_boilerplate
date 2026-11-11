/**
 * Interactive DOM recorder for test authoring.
 *
 * Launches a browser, logs in, then records as you manually navigate:
 *   - Auto-captures selector maps each time the page changes
 *   - Captures highlighted text + its element context for verification steps
 *   - Press Ctrl+C to end the session and write everything to disk
 *
 * Usage (from wdio-web/):
 *   npm run record
 *   $env:ANALYSE_URL="https://your-app.example.com/"; npm run record
 *   $env:ANALYSE_USER="your-user"; $env:ANALYSE_PASS="your-password"; npm run record
 */

import { remote } from 'webdriverio'
import { scrubDom, suggestSelectors } from './domAnalyser.js'
import config from './config.js'
import { writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'

const targetUrl = process.env.ANALYSE_URL  ?? config.BaseUrl
const username  = process.env.ANALYSE_USER ?? config.UsernameAuto
const password  = process.env.ANALYSE_PASS ?? config.PasswordAuto

// Session output directory
const sessionTs = new Date().toISOString().replace(/[:.]/g, '-')
const outDir    = join(process.cwd(), 'screenshots', 'maintenance', `session-${sessionTs}`)
mkdirSync(outDir, { recursive: true })

/** Event pushed into window.__recorder.events by the injected script. */
interface RecorderEvent {
    type: string
    text: string
    tag: string
    id: string
    name: string
    testId: string
    label?: string
}

/** A highlighted-text capture written to selections.json. */
interface TextSelection {
    text: string
    element: string
    tag: string
    url: string
    assertion: string
}

const selections: TextSelection[] = []   // accumulated text selections
const capturedUrls = new Set<string>()
let   lastUrl = ''

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err)
}

// ─── JS injected into the browser page ───────────────────────────────────────
// Guards against double-registration. Returns and drains any queued events.
const INJECT_AND_DRAIN = `
    if (!window.__recorder) {
        window.__recorder = { events: [] };

        document.addEventListener('mouseup', () => {
            const sel   = window.getSelection();
            const text  = sel ? sel.toString().trim() : '';
            if (text.length === 0) return;

            const range  = sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
            const node   = range ? range.commonAncestorContainer : null;
            const el     = node
                ? (node.nodeType === 1 ? node : node.parentElement)
                : null;

            window.__recorder.events.push({
                type:    'selection',
                text,
                tag:     el ? el.tagName.toLowerCase() : '',
                id:      el ? (el.getAttribute('id') || '') : '',
                name:    el ? (el.getAttribute('name') || '') : '',
                testId:  el ? (el.getAttribute('data-testid') || '') : '',
                label:   el ? (el.closest('label') || document.querySelector('label[for="' + (el.id || '') + '"]') || {}).textContent?.trim() : '',
            });
        });
    }
    const events = window.__recorder.events.splice(0);
    return events;
`

// Built from a string, so the compiler can't know its return type — treated as unknown
// and validated with Array.isArray() at the call sites.
const drainScript = new Function(`return (async () => { ${INJECT_AND_DRAIN} })()`) as () => unknown

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function waitForSpinner(browser: WebdriverIO.Browser): Promise<void> {
    const spinner = await browser.$("//*[@id='replaceable' and @style='cursor: wait;']")
    try {
        if (await spinner.isDisplayed()) {
            await spinner.waitForDisplayed({ reverse: true, timeout: 30000 })
        }
    } catch { /* gone or never appeared */ }
}

// Inject into outer document and main iframe, drain events from both
async function injectAndDrain(browser: WebdriverIO.Browser): Promise<RecorderEvent[]> {
    const events: RecorderEvent[] = []

    try {
        const outer = await browser.execute(drainScript)
        if (Array.isArray(outer)) events.push(...(outer as RecorderEvent[]))
    } catch { /* page may be mid-navigation */ }

    try {
        const iframe = await browser.$('iframe:not([id*="ifr"])')
        if (await iframe.isExisting()) {
            await browser.switchFrame(iframe)
            const inner = await browser.execute(drainScript)
            if (Array.isArray(inner)) events.push(...(inner as RecorderEvent[]))
            await browser.switchFrame(null)
        }
    } catch { /* iframe may not be ready */ }

    return events
}

async function captureDom(browser: WebdriverIO.Browser, label: string): Promise<void> {
    if (capturedUrls.has(label)) return
    capturedUrls.add(label)

    let rawHtml: string
    let capturedFrom: string
    try {
        const iframe = await browser.$('iframe:not([id*="ifr"])')
        if (await iframe.isExisting()) {
            await browser.switchFrame(iframe)
            rawHtml = await browser.execute(() => document.body.outerHTML)
            await browser.switchFrame(null)
            capturedFrom = 'iframe'
        } else {
            rawHtml = await browser.execute(() => document.documentElement.outerHTML)
            capturedFrom = 'document'
        }
    } catch { return }

    const suggestions = suggestSelectors(scrubDom(rawHtml))
    const safeName    = label.replace(/[^a-z0-9]/gi, '-').replace(/-+/g, '-').toLowerCase().slice(0, 80)
    const outPath     = join(outDir, `selectors-${safeName}.json`)
    writeFileSync(outPath, JSON.stringify({ url: label, capturedFrom, elements: suggestions }, null, 2))
    console.log(`  [Recorder] ${suggestions.length} elements captured → selectors-${safeName}.json`)
}

function writeSummary(): void {
    if (selections.length > 0) {
        const path = join(outDir, 'selections.json')
        writeFileSync(path, JSON.stringify(selections, null, 2))
        console.log(`\n[Recorder] ${selections.length} text selections → selections.json`)
    }
    console.log(`[Recorder] Session saved to: ${outDir}`)
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
    const browser = await remote({
        logLevel: 'warn',
        capabilities: {
            browserName: 'chrome',
            acceptInsecureCerts: true,
            'goog:chromeOptions': {
                prefs: {
                    'credentials_enable_service': false,
                    'safebrowsing.enabled': false,
                },
                args: [
                    '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
                    '--disable-infobars', '--disable-extensions',
                    '--ignore-certificate-errors',
                    '--disable-features=IsolateOrigins,site-per-process',
                    '--window-size=1920,1080',
                ]
            }
        }
    })

    process.on('SIGINT', async () => {
        console.log('\n[Recorder] Stopping session...')
        writeSummary()
        await browser.deleteSession().catch(() => {})
        process.exit(0)
    })

    try {
        // 1. Login
        console.log(`\n[Recorder] Opening ${targetUrl}`)
        await browser.url(targetUrl)
        await waitForSpinner(browser)

        console.log(`[Recorder] Logging in as "${username}"`)
        const userField = await browser.$("//input[contains(@name,'username')]")
        await userField.waitForDisplayed({ timeout: 15000 })
        await userField.setValue(username)
        await browser.$("//input[contains(@name,'password')]").setValue(password)
        await waitForSpinner(browser)
        const submitBtn = await browser.$("//span[@widgetid='login']")
        await submitBtn.scrollIntoView()
        await submitBtn.click()
        await waitForSpinner(browser)
        console.log('[Recorder] Login complete\n')

        // Capture landing page
        lastUrl = await browser.getUrl()
        await captureDom(browser, lastUrl)

        console.log('━'.repeat(60))
        console.log(' Navigate freely. The recorder is watching.')
        console.log(' Highlight any text to capture it for verification.')
        console.log(' Press Ctrl+C to end the session.')
        console.log('━'.repeat(60) + '\n')

        // 2. Polling loop
        while (true) {
            await browser.pause(600)

            // Check for page navigation
            let currentUrl = lastUrl
            try { currentUrl = await browser.getUrl() } catch { continue }

            if (currentUrl !== lastUrl) {
                lastUrl = currentUrl
                console.log(`\n[Recorder] Page: ${currentUrl}`)
                await browser.pause(1500)
                await waitForSpinner(browser)
                await captureDom(browser, currentUrl)
            }

            // Drain events (selections + any SPA nav events from injected script)
            const events = await injectAndDrain(browser)
            for (const event of events) {
                if (event.type !== 'selection') continue

                // Build assertion hint from available attributes
                const hint = event.testId  ? `[data-testid="${event.testId}"]`
                           : event.name    ? `${event.tag}[name="${event.name}"]`
                           : event.id      ? `#${event.id}`
                           : event.label   ? `//label[.='${event.label}']//following::${event.tag}[1]`
                           : event.tag     || 'unknown'

                console.log(`[Recorder] Selected: "${event.text}"`)
                console.log(`           Element:  ${hint}`)

                selections.push({
                    text:    event.text,
                    element: hint,
                    tag:     event.tag,
                    url:     currentUrl,
                    // Ready-to-use assertion snippet
                    assertion: `expect(await ${hint.startsWith('//') ? `$('${hint}')` : `$("${hint}")`}.getText()).toContain('${event.text}')`
                })
            }
        }

    } catch (err) {
        const message = errorMessage(err)
        if (!message.includes('session deleted') && !message.includes('no such session')) {
            console.error('[Recorder] Error:', message)
        }
        writeSummary()
        await browser.deleteSession().catch(() => {})
    }
}

main().catch(err => {
    console.error('[Recorder] Fatal:', errorMessage(err))
    process.exit(1)
})
