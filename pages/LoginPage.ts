import { $ } from '@wdio/globals';
import { BasePage } from './BasePage.js';
import config from '../utils/config.js';
import selfHealing from '../utils/selfHealingElement.js';

/**
 * Ranked selectors for the login form, most stable first:
 * data-test hook → id → name → placeholder/type.
 * login() finds each element through selfHealing, so if a selector stops matching
 * (e.g. a data-test hook or id is removed) the next one is used and the heal is logged.
 */
export const loginSelectors = {
  username: ['[data-test="username"]', '#user-name', 'input[name="user-name"]', 'input[placeholder="Username"]'],
  password: ['[data-test="password"]', '#password', 'input[name="password"]', 'input[type="password"]'],
  loginButton: ['[data-test="login-button"]', '#login-button', 'input[name="login-button"]', "//input[@type='submit']"],
};

/**
 * Login page of the Swag Labs demo shop (https://www.saucedemo.com),
 * a public site built for test automation practice.
 */
class LoginPage extends BasePage {
  get url(): string {
    return '/';
  }

  get inputUsername() {
    return $(loginSelectors.username[0]);
  }

  get inputPassword() {
    return $(loginSelectors.password[0]);
  }

  get btnSubmit() {
    return $(loginSelectors.loginButton[0]);
  }

  get errorMessage() {
    return $('[data-test="error"]');
  }

  // Available once logged in (inventory page)
  get menuButton() {
    return $('#react-burger-menu-btn');
  }

  get logoutLink() {
    return $('#logout_sidebar_link');
  }

  async login(username: string, password: string): Promise<void> {
    const usernameField = await selfHealing.resolve('Username field', loginSelectors.username);
    await usernameField.setValue(username);
    const passwordField = await selfHealing.resolve('Password field', loginSelectors.password);
    await passwordField.setValue(password);
    const loginButton = await selfHealing.resolve('Login button', loginSelectors.loginButton);
    await loginButton.click();
  }

  async loginSuite(): Promise<void> {
    await this.login(config.UsernameAuto, config.PasswordAuto);
  }

  async logout(): Promise<void> {
    await this.menuButton.click();
    await this.logoutLink.waitForDisplayed();
    await this.logoutLink.click();
  }
}

export default new LoginPage();
export const loginPage = new LoginPage();
