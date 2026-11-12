import fs from 'node:fs';
import path from 'node:path';
import { $, browser } from '@wdio/globals';
import allureReporter from '@wdio/allure-reporter';
import type { ChainablePromiseElement } from 'webdriverio';

// One JSON object per line, so parallel workers can append without overwriting each other
const HEALING_LOG = path.resolve('screenshots', 'maintenance', 'healing-log.jsonl');

export interface HealingLogEntry {
  timestamp: string;
  element: string;
  tier: number;
  brokenSelector: string;
  usedSelector: string;
}

class SelfHealingElement {
  private heals: HealingLogEntry[] = [];

  /**
   * Finds an element using a ranked list of selectors, most stable first (tier 0).
   * Polls all selectors until one matches (up to `timeout` ms) and uses the lowest tier that matches.
   * When that isn't tier 0 the element has been "healed": the heal is logged to the console,
   * appended to screenshots/maintenance/healing-log.jsonl and attached to the Allure report,
   * so the broken selector can be fixed.
   *
   * @param elementName  Human-readable name used in logs and errors, e.g. "Login button"
   * @param selectors    Ranked selectors (CSS or XPath), best first
   */
  async resolve(elementName: string, selectors: string[], timeout = 10000): Promise<ChainablePromiseElement> {
    if (selectors.length === 0) {
      throw new Error(`[SelfHealing] No selectors given for "${elementName}"`);
    }

    let tier = -1;
    try {
      await browser.waitUntil(
        async () => {
          tier = await this.firstMatchingTier(selectors);
          return tier >= 0;
        },
        { timeout, interval: 250 }
      );
    } catch {
      // Timed out: reported below with the full selector list
    }

    if (tier < 0) {
      throw new Error(
        `[SelfHealing] All ${selectors.length} selectors failed for "${elementName}" within ${timeout}ms: ${selectors.join(' | ')}`
      );
    }

    if (tier > 0) {
      await this.logHeal(elementName, selectors[0], selectors[tier], tier);
    }
    return $(selectors[tier]);
  }

  /** Heals recorded since the last clearHeals() (cleared before each scenario). */
  getHeals(): readonly HealingLogEntry[] {
    return this.heals;
  }

  clearHeals(): void {
    this.heals = [];
  }

  private async firstMatchingTier(selectors: string[]): Promise<number> {
    for (let tier = 0; tier < selectors.length; tier++) {
      try {
        if (await $(selectors[tier]).isExisting()) {
          return tier;
        }
      } catch {
        // Invalid selector: try the next tier
      }
    }
    return -1;
  }

  private async logHeal(elementName: string, brokenSelector: string, usedSelector: string, tier: number): Promise<void> {
    const entry: HealingLogEntry = {
      timestamp: new Date().toISOString(),
      element: elementName,
      tier,
      brokenSelector,
      usedSelector,
    };
    this.heals.push(entry);
    console.warn(`[SelfHealing] Healed "${elementName}" using tier-${tier} selector ${usedSelector} (broken: ${brokenSelector})`);

    try {
      fs.mkdirSync(path.dirname(HEALING_LOG), { recursive: true });
      fs.appendFileSync(HEALING_LOG, JSON.stringify(entry) + '\n');
    } catch (err) {
      console.error('[SelfHealing] Could not write healing log:', err instanceof Error ? err.message : err);
    }

    await allureReporter.addAttachment(`Self-healed: ${elementName}`, JSON.stringify(entry, null, 2), 'application/json');
  }
}

export default new SelfHealingElement();
