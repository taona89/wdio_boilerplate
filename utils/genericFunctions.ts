import { $, browser } from '@wdio/globals';

class GenericFunctions {
  get imgLoading() {
    return $("//img[contains(@class,'loading') or contains(@src,'loading')]");
  }

  async waitForSpinner(): Promise<void> {
    try {
      await this.imgLoading.waitForExist({ reverse: true, timeout: 30000 });
    } catch {
      // spinner may not be present
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async inputText(element: any, text: string): Promise<void> {
    await element.setValue(text);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async clickElement(element: any): Promise<void> {
    await element.click();
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async verifyElementIsVisible(element: any): Promise<void> {
    await element.waitForDisplayed({ timeout: 10000 });
  }

  // Waits until every <img> on the page has finished loading, so screenshots
  // don't capture half-rendered images.
  async waitForImagesLoaded(timeout = 10000): Promise<void> {
    await browser.waitUntil(
      async () => browser.execute(() => Array.from(document.images).every((img) => img.complete)),
      { timeout, timeoutMsg: 'Images did not finish loading' }
    );
  }
}

export default new GenericFunctions();
