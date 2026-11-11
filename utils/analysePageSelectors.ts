/**
 * DOM selector analyser — runs as a wdio Mocha spec via wdio.analyse.conf.js.
 * Logs in, optionally navigates a menu path, then writes a ranked selector map to JSON.
 *
 * Pass options via environment variables:
 *
 *   ANALYSE_URL   Base app URL           (default: config.BaseUrl)
 *   ANALYSE_NAV   ">" separated menu path to click before capture (optional)
 *   ANALYSE_USER  Login username         (default: config.UsernameAuto)
 *   ANALYSE_PASS  Login password         (default: config.PasswordAuto)
 *   ANALYSE_OUT   Output JSON file path  (default: screenshots/maintenance/selector-map-<ts>.json)
 *
 * PowerShell examples:
 *   npm run analyse
 *   $env:ANALYSE_NAV="Menu > Submenu"; npm run analyse
 *   $env:ANALYSE_URL="https://your-app.example.com/"; $env:ANALYSE_NAV="Menu > Submenu"; npm run analyse
 */

/// <reference types="mocha" />

import { $, browser } from '@wdio/globals'
import { scrubDom, suggestSelectors } from './domAnalyser.js'
import config from './config.js'
import { writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'

const targetUrl = process.env.ANALYSE_URL  ?? config.BaseUrl
const navPath   = process.env.ANALYSE_NAV  ?? null
const username  = process.env.ANALYSE_USER ?? config.UsernameAuto
const password  = process.env.ANALYSE_PASS ?? config.PasswordAuto
const outFile   = process.env.ANALYSE_OUT  ?? null

async function waitForSpinner(): Promise<void> {
    const spinner = await $("//*[@id='replaceable' and @style='cursor: wait;']")
    try {
        if (await spinner.isDisplayed()) {
            await spinner.waitForDisplayed({ reverse: true, timeout: 30000 })
        }
    } catch { /* gone or never appeared */ }
}

describe('DOM Selector Analyser', () => {
    it('captures selector map from target page', async () => {

        // 1. Open the app
        console.log(`\n[Analyser] Opening ${targetUrl}`)
        await browser.url(targetUrl)
        await waitForSpinner()

        // 2. Login
        console.log(`[Analyser] Logging in as "${username}"`)
        const usernameField = await $("//input[contains(@name,'username')]")
        await usernameField.waitForDisplayed({ timeout: 15000 })
        await usernameField.setValue(username)
        await $("//input[contains(@name,'password')]").setValue(password)
        await waitForSpinner()
        const submitBtn = await $("//span[@widgetid='login']")
        await submitBtn.scrollIntoView()
        await submitBtn.click()
        await waitForSpinner()
        console.log('[Analyser] Login complete')

        // 3. Navigate menu path (if provided)
        if (navPath) {
            const steps = navPath.split('>').map(s => s.trim())
            for (const step of steps) {
                console.log(`[Analyser] Clicking: "${step}"`)

                // Fresh iframe check each step — page may have changed
                const iframe = await $('iframe:not([id*="ifr"])')
                const hasIframe = await iframe.isExisting()
                if (hasIframe) await browser.switchFrame(iframe)

                const el = await $(
                    `//*[self::a or self::span or self::div or self::li or self::button]` +
                    `[normalize-space(text())='${step}' or normalize-space()='${step}']`
                )
                await el.scrollIntoView()
                await el.click()
                await browser.switchFrame(null)
                await waitForSpinner()
                await browser.pause(1000)
            }
        }

        await browser.pause(1500)

        // 4. Capture DOM — prefer main app iframe content
        let rawHtml: string
        let capturedFrom: string
        const iframe = await $('iframe:not([id*="ifr"])')
        if (await iframe.isExisting()) {
            await browser.switchFrame(iframe)
            rawHtml = await browser.execute(() => document.body.outerHTML)
            await browser.switchFrame(null)
            capturedFrom = 'main app iframe'
        } else {
            rawHtml = await browser.execute(() => document.documentElement.outerHTML)
            capturedFrom = 'main document'
        }
        console.log(`[Analyser] DOM captured from: ${capturedFrom}`)

        // 5. Analyse and write
        const suggestions = suggestSelectors(scrubDom(rawHtml))
        const outDir = join(process.cwd(), 'screenshots', 'maintenance')
        mkdirSync(outDir, { recursive: true })
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
        const outPath = outFile ?? join(outDir, `selector-map-${timestamp}.json`)
        writeFileSync(outPath, JSON.stringify(suggestions, null, 2))
        console.log(`[Analyser] ${suggestions.length} elements → ${outPath}\n`)
    })
})
