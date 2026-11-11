import type { Options } from "@wdio/types";
import * as dotenv from "dotenv";
import * as path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const browserName = process.env.BROWSER ?? "chrome";
const tags = process.env.TAGS;

export const config: Options.Testrunner = {
  runner: "local",
  autoCompileOpts: {
    autoCompile: true,
    tsNodeOpts: {
      project: path.join(__dirname, "tsconfig.json"),
      transpileOnly: true,
    },
  },

  specs: ["./features/**/*.feature"],
  exclude: [],

  maxInstances: 5,

  capabilities: [
    {
      browserName: browserName,
      acceptInsecureCerts: true,
      pageLoadStrategy: "normal",
      "goog:chromeOptions":
        browserName === "chrome"
          ? {
              prefs: {
                credentials_enable_service: false,
                "profile.password_manager_enabled": false,
                "profile.password_manager_leak_detection": false,
                "safebrowsing.enabled": false,
              },
              args: [
                "--headless",
                "--disable-gpu",
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--window-size=1920,1080",
                "--disable-extensions",
                "--disable-notifications",
                "--force-device-scale-factor=1",
                "--disable-font-subpixel-positioning",
                "--disable-lcd-text",
              ],
            }
          : undefined,
      "moz:firefoxOptions":
        browserName === "firefox"
          ? { args: ["-headless"] }
          : undefined,
    },
  ],

  logLevel: "warn",
  bail: 0,
  baseUrl: process.env.BASE_URL ?? "https://www.saucedemo.com",
  waitforTimeout: 10000,
  connectionRetryTimeout: 120000,
  connectionRetryCount: 3,

  services: [],

  framework: "cucumber",
  cucumberOpts: {
    require: ["./step-definitions/**/*.ts"],
    backtrace: false,
    requireModule: [],
    dryRun: false,
    failFast: false,
    snippets: true,
    source: true,
    strict: false,
    tagExpression: tags ?? "",
    timeout: 60000,
    ignoreUndefinedDefinitions: false,
  },

  reporters: [
    "spec",
    [
      "allure",
      {
        outputDir: "allure-results",
        disableWebdriverStepsReporting: false,
        disableWebdriverScreenshotsReporting: false,
        addConsoleLogs: true,
      },
    ],
  ],

  afterStep: async function (_step, _scenario, { error }) {
    if (error) {
      await browser.takeScreenshot();
    }
  },
};
