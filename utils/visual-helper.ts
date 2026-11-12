import assert from 'node:assert';
import fs from 'node:fs';
import { browser } from '@wdio/globals';
import allureReporter from '@wdio/allure-reporter';
import config from './config.js';

/** The part of @wdio/visual-service's compare result (returnAllCompareData: true) used here. */
interface CompareData {
  misMatchPercentage: number;
  folders: {
    actual: string;
    baseline: string;
    /** Only written when the mismatch is above `saveAboveTolerance` */
    diff?: string;
  };
}

function isCompareData(result: unknown): result is CompareData {
  return typeof result === 'object' && result !== null && 'misMatchPercentage' in result && 'folders' in result;
}

async function attachPng(title: string, filePath: string | undefined): Promise<void> {
  if (filePath && fs.existsSync(filePath)) {
    await allureReporter.addAttachment(title, fs.readFileSync(filePath), 'image/png');
  }
}

/**
 * Compares the visible page with its baseline in visual-baseline/ and adds the images to the
 * Allure report: the screenshot on every check, plus the baseline and the highlighted diff when
 * the check fails. Throws when more than `tolerance` % of the pixels differ.
 * On the first run there is no baseline yet: the screenshot is saved as the baseline and the check passes.
 */
export async function checkScreenAgainstBaseline(name: string, tolerance = config.VisualTolerance): Promise<void> {
  const result = await browser.checkScreen(name, {
    returnAllCompareData: true,
    // Only write a diff image when the check fails
    saveAboveTolerance: tolerance,
  });

  if (!isCompareData(result)) {
    throw new Error(`Visual check "${name}" returned no compare data`);
  }

  const { misMatchPercentage, folders } = result;
  await attachPng(`Screenshot: ${name}`, folders.actual);

  if (misMatchPercentage > tolerance) {
    await attachPng(`Baseline: ${name}`, folders.baseline);
    await attachPng(`Diff: ${name}`, folders.diff);
    // An AssertionError makes Allure report the step as "failed" (red) rather than "broken"
    assert.fail(
      `Screenshot "${name}" differs from its baseline by ${misMatchPercentage}% (allowed: ${tolerance}%). ` +
        `Diff image: ${folders.diff ?? 'not written'}`
    );
  }
}
