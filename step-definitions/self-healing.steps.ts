import { Before, Given, When, Then } from '@wdio/cucumber-framework';
import type { DataTable } from '@cucumber/cucumber';
import { browser, expect } from '@wdio/globals';
import LoginPage from '../pages/LoginPage.js';
import selfHealing from '../utils/selfHealingElement.js';

let loginError: Error | undefined;

Before(() => {
  selfHealing.clearHeals();
  loginError = undefined;
});

// Simulates a front-end change by stripping attributes from the login form's inputs
// (username, password and the login button).
Given(/^the login form has lost its "(.*)" attributes$/, async (attributes: string) => {
  const names = attributes.split(',').map((name) => name.trim()).filter(Boolean);
  const changed = await browser.execute((attrs: string[]) => {
    const inputs = Array.from(document.querySelectorAll('form input'));
    inputs.forEach((input) => attrs.forEach((attr) => input.removeAttribute(attr)));
    return inputs.length;
  }, names);
  expect(changed).toBe(3);
});

When(/^the user tries to log in with username "(.*)" and password "(.*)"$/, async (username: string, password: string) => {
  try {
    await LoginPage.login(username, password);
  } catch (err) {
    loginError = err instanceof Error ? err : new Error(String(err));
  }
});

Then(/^no locators should have been healed$/, () => {
  expect(selfHealing.getHeals()).toEqual([]);
});

Then(/^these locators should have been healed:$/, (table: DataTable) => {
  const expected = table.hashes().map((row) => ({ element: row.element, tier: Number(row.tier) }));
  const actual = selfHealing.getHeals().map((heal) => ({ element: heal.element, tier: heal.tier }));
  expect(actual).toEqual(expected);
});

Then(/^the login should fail because no selector matched the "(.*)"$/, (element: string) => {
  expect(loginError?.message).toContain(`selectors failed for "${element}"`);
});
