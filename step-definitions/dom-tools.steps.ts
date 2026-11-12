import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Before, Given, When, Then } from '@wdio/cucumber-framework';
import type { DataTable } from '@cucumber/cucumber';
import { $, browser, expect } from '@wdio/globals';
import {
  analyseCurrentPage,
  analyseSettingsFromEnv,
  followMenuPath,
  login,
  openPage,
  summariseSelectorMap,
  writeSelectorMap,
  type PageCapture,
  type SelectorMapEntry,
} from '../utils/analysePageSelectors.js';
import { captureDom, injectAndDrain, toTextSelection, type TextSelection } from '../utils/recordSession.js';

const FIXTURE_PAGE = path.resolve('features', 'tools', 'fixtures', 'analyser-fixture.html');
const RECORDER_TEST_DIR = path.resolve('screenshots', 'maintenance', 'recorder-test');

interface ToolState {
  capture?: PageCapture;
  scrubbed?: string;
  entries?: SelectorMapEntry[];
  selection?: TextSelection;
  recorderMap?: string;
}
let state: ToolState = {};

Before({ tags: '@tools' }, () => {
  state = {};
});

function analysed(): Required<Pick<ToolState, 'capture' | 'scrubbed' | 'entries'>> {
  if (!state.capture || state.scrubbed === undefined || !state.entries) {
    throw new Error('No page has been analysed yet — use "When the analyser captures the page DOM" first');
  }
  return { capture: state.capture, scrubbed: state.scrubbed, entries: state.entries };
}

// ─── Analyser ────────────────────────────────────────────────────────────────

Given(/^the analyser fixture page is open$/, async () => {
  await openPage(pathToFileURL(FIXTURE_PAGE).href);
});

Given(/^the analyser has opened the page "(.*)"$/, async (url: string) => {
  await openPage(url);
});

Given(/^the analyser has logged in as "(.*)" with password "(.*)"$/, async (username: string, password: string) => {
  await login(username, password);
});

Given(/^the analyser has followed the menu path "(.*)"$/, async (navPath: string) => {
  await followMenuPath(navPath);
});

Given(/^the analyser has opened the ANALYSE_URL page$/, async () => {
  await openPage(analyseSettingsFromEnv().url);
});

Given(/^the analyser has logged in as ANALYSE_USER, if set$/, async () => {
  const { username, password } = analyseSettingsFromEnv();
  if (username) await login(username, password);
});

Given(/^the analyser has followed the ANALYSE_NAV menu path, if set$/, async () => {
  const { navPath } = analyseSettingsFromEnv();
  if (navPath) await followMenuPath(navPath);
});

When(/^the analyser captures the page DOM$/, async () => {
  Object.assign(state, await analyseCurrentPage());
  const { capture, entries } = analysed();
  console.log(`\n[Analyser] ${capture.url} (${capture.capturedFrom}): ${entries.length} elements`);
  console.log(summariseSelectorMap(entries).join('\n'));
});

Then(/^the scrubbed DOM should not contain scripts, styles or inline image data$/, () => {
  const { scrubbed } = analysed();
  expect(scrubbed).not.toMatch(/<script\b/i);
  expect(scrubbed).not.toMatch(/<style\b/i);
  expect(scrubbed).not.toContain('scripts must be scrubbed');
  expect(scrubbed).not.toContain('base64,');
  expect(scrubbed).toContain('[BASE64_IMG_REMOVED]');
});

Then(/^every suggested selector should be valid and match at least one element$/, () => {
  const broken = analysed().entries.flatMap((entry) =>
    entry.suggestions
      .filter((s) => s.matches < 1)
      .map((s) => `${entry.element}: ${s.selector} → ${s.matches === -1 ? 'invalid selector' : 'no match'}`)
  );
  expect(broken).toEqual([]);
});

Then(/^each element's unique selectors should all find the same element$/, () => {
  const inconsistent = analysed()
    .entries.filter((entry) => new Set(entry.suggestions.filter((s) => s.matches === 1).map((s) => s.firstMatchIndex)).size > 1)
    .map((entry) => `${entry.element}: ${entry.suggestions.map((s) => `${s.selector} → element #${s.firstMatchIndex}`).join(', ')}`);
  expect(inconsistent).toEqual([]);
});

Then(/^the selector map should include these unique selectors:$/, (table: DataTable) => {
  const unique = new Set(analysed().entries.flatMap((entry) => entry.suggestions.filter((s) => s.matches === 1).map((s) => s.selector)));
  const missing = table.hashes().map((row) => row.selector).filter((selector) => !unique.has(selector));
  expect(missing).toEqual([]);
});

Then(/^the selector map should be written to a file$/, () => {
  const { capture, entries } = analysed();
  const mapPath = writeSelectorMap(capture, entries, analyseSettingsFromEnv().outFile);
  console.log(`[Analyser] Selector map → ${mapPath}`);
  const written = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  expect(written.url).toBe(capture.url);
  expect(written.elements).toHaveLength(entries.length);
});

Then(/^the page should be "(.*)"$/, async (urlPath: string) => {
  await expect(browser).toHaveUrl(expect.stringContaining(urlPath));
});

// ─── Recorder ────────────────────────────────────────────────────────────────

Given(/^the recorder is watching the page$/, async () => {
  await injectAndDrain(browser);
});

// Selects the text the way a mouse drag would, then releases the mouse
When(/^the user highlights the text "(.*)"$/, async (text: string) => {
  const selected = await browser.execute((wanted: string) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = (node.textContent ?? '').indexOf(wanted);
      if (start >= 0) {
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + wanted.length);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        return true;
      }
    }
    return false;
  }, text);
  expect(selected).toBe(true);
});

Then(/^the recorder should capture the highlighted text "(.*)"$/, async (text: string) => {
  const events = await injectAndDrain(browser);
  const event = events.find((e) => e.type === 'selection');
  expect(event?.text).toBe(text);
  state.selection = toTextSelection(event!, await browser.getUrl());
  console.log(`[Recorder] ${state.selection.element}\n           ${state.selection.assertion}`);
});

Then(/^the recorded selector should be '(.*)'$/, (selector: string) => {
  expect(state.selection?.element).toBe(selector);
});

// Runs the generated assertion code exactly as a test author would paste it
Then(/^the recorded assertion should pass on the page$/, async () => {
  const assertion = state.selection?.assertion;
  if (!assertion) throw new Error('No selection was recorded');
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  await new AsyncFunction('expect', '$', assertion)(expect, $);
});

When(/^the recorder captures the page as "(.*)"$/, async (label: string) => {
  state.recorderMap = await captureDom(browser, label, RECORDER_TEST_DIR);
});

Then(/^the recorder's selector map should list at least (\d+) elements$/, (minimum: string) => {
  if (!state.recorderMap) throw new Error('The recorder has not captured a page');
  const written = JSON.parse(fs.readFileSync(state.recorderMap, 'utf8'));
  expect(written.elements.length).toBeGreaterThanOrEqual(Number(minimum));
});
