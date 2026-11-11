import { $ } from '@wdio/globals';
import { BasePage } from './BasePage.js';
import config from '../utils/config.js';

/**
 * Login page of the Swag Labs demo shop (https://www.saucedemo.com),
 * a public site built for test automation practice.
 */
class LoginPage extends BasePage {
  get url(): string {
    return '/';
  }

  get inputUsername() {
    return $('#user-name');
  }

  get inputPassword() {
    return $('#password');
  }

  get btnSubmit() {
    return $('#login-button');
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
    await this.inputUsername.setValue(username);
    await this.inputPassword.setValue(password);
    await this.btnSubmit.click();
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
