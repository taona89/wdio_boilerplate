import { browser, $ } from "@wdio/globals";

export abstract class BasePage {
  abstract get url(): string;

  async open(): Promise<void> {
    await browser.url(this.url);
  }

  async waitForPageLoad(timeout = 10000): Promise<void> {
    await browser.waitUntil(
      async () => {
        const state = await browser.execute(() => document.readyState);
        return state === "complete";
      },
      { timeout, timeoutMsg: "Page did not finish loading" }
    );
  }

  async getTitle(): Promise<string> {
    return browser.getTitle();
  }

  async takeScreenshot(name?: string): Promise<string> {
    const data = await browser.takeScreenshot();
    if (name) {
      console.log(`Screenshot taken: ${name}`);
    }
    return data;
  }

  async scrollToElement(selector: string): Promise<void> {
    const element = await $(selector);
    await element.scrollIntoView();
  }
}
