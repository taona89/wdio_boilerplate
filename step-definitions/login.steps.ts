import { Given, When, Then } from '@wdio/cucumber-framework';
import { $, expect } from '@wdio/globals';
import LoginPage from '../pages/LoginPage.js';
import genericFunction from '../utils/genericFunctions.js';

Given(/^no user is logged in$/, async () => {
  await LoginPage.open();
  const isLoginPage = await LoginPage.inputUsername.isExisting();
  if (!isLoginPage) {
    await LoginPage.logout();
    await LoginPage.open();
  }
});

Given(/^the user is on the login page$/, async () => {
  await genericFunction.verifyElementIsVisible(LoginPage.inputUsername);
});

When(/^the user logs in with username "(.*)" and password "(.*)"$/, async (username: string, password: string) => {
  await LoginPage.login(username, password);
});

Then(/^the user should see the message "(.*)"$/, async (message: string) => {
  await expect($(`//*[text()='${message}']`)).toBeExisting();
});

Then(/^the login page should still be displayed$/, async () => {
  await genericFunction.verifyElementIsVisible(LoginPage.inputUsername);
});
