import fs from 'node:fs'
import path from 'node:path'
import { $ } from '@wdio/globals'
import type { ChainablePromiseElement } from 'webdriverio'

const HEALING_LOG = path.resolve('./screenshots/maintenance/healing-log.json')

interface HealingLogEntry {
    timestamp: string
    element: string
    tier: number
    brokenSelector: string
    usedSelector: string
}

class SelfHealingElement {

    /**
     * Resolves the first working selector from a ranked list.
     * Tier 0 = most stable (data-testid, aria-label etc.)
     * Higher tiers = more fragile (positional XPath)
     *
     * @param elementName  Human-readable name for logging
     * @param selectors    Ranked list, best first
     */
    async resolve(elementName: string, selectors: string[]): Promise<ChainablePromiseElement> {
        for (let tier = 0; tier < selectors.length; tier++) {
            try {
                const el = await $(selectors[tier])
                await el.waitForExist({ timeout: 5000 })
                if (tier > 0) {
                    this._logHeal(elementName, selectors[0], selectors[tier], tier)
                }
                return el
            } catch {
                // selector failed, try next tier
            }
        }
        throw new Error(`[SelfHealing] All ${selectors.length} selectors failed for: "${elementName}"`)
    }

    private _logHeal(elementName: string, brokenSelector: string, usedSelector: string, tier: number): void {
        const entry: HealingLogEntry = {
            timestamp: new Date().toISOString(),
            element: elementName,
            tier,
            brokenSelector,
            usedSelector,
        }
        console.warn(`[SelfHealing] Healed "${elementName}" using tier-${tier} selector: ${usedSelector}`)

        try {
            const existing: HealingLogEntry[] = fs.existsSync(HEALING_LOG)
                ? JSON.parse(fs.readFileSync(HEALING_LOG, 'utf8'))
                : []
            existing.push(entry)
            fs.writeFileSync(HEALING_LOG, JSON.stringify(existing, null, 2))
        } catch (err) {
            console.error('[SelfHealing] Could not write healing log:', err instanceof Error ? err.message : err)
        }
    }
}

export default new SelfHealingElement()
