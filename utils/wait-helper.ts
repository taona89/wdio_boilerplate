import { browser } from "@wdio/globals";

export class WaitHelper {
  static async waitForUrl(
    urlFragment: string,
    timeout = 10000
  ): Promise<void> {
    await browser.waitUntil(
      async () => (await browser.getUrl()).includes(urlFragment),
      { timeout, timeoutMsg: `URL did not contain "${urlFragment}" within ${timeout}ms` }
    );
  }

  static async waitForPageTitle(
    expectedTitle: string,
    timeout = 10000
  ): Promise<void> {
    await browser.waitUntil(
      async () => (await browser.getTitle()) === expectedTitle,
      { timeout, timeoutMsg: `Page title was not "${expectedTitle}" within ${timeout}ms` }
    );
  }

  static async pause(ms: number): Promise<void> {
    await browser.pause(ms);
  }
}
