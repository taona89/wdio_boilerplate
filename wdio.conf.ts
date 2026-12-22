import type { Options } from "@wdio/types";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const browserName = process.env.BROWSER ?? "chrome";
const tags = process.env.TAGS;

// Step definitions are listed here and passed to Cucumber as absolute file paths,
// not as a glob. On Windows, @wdio/cucumber-framework turns `require` globs into
// file:// URLs before globbing, so a project path with spaces (e.g. "OneDrive - Company")
// becomes "%20", matches nothing, and every step fails as "not defined".
const stepDefinitionsDir = path.join(__dirname, "step-definitions");
const stepDefinitions = fs
  .readdirSync(stepDefinitionsDir, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts"))
  .map((file) => path.join(stepDefinitionsDir, file));

if (stepDefinitions.length === 0) {
  throw new Error(`No step definition files (*.ts) found in ${stepDefinitionsDir}`);
}

export const config: Options.Testrunner = {
  runner: "local",
  // Headless Chrome needs no virtual display, and the xvfb-run wrapper WDIO adds on Linux
  // breaks its channel to the workers on GitHub runners ("write EINVAL").
  autoXvfb: process.env.HEADLESS !== "true",
  autoCompileOpts: {
    autoCompile: true,
    tsNodeOpts: {
      project: path.join(__dirname, "tsconfig.json"),
      transpileOnly: true,
    },
  },

  specs: ["./features/**/*.feature"],
  // DOM tooling features run separately: npm run test:tools / npm run analyse (wdio.tools.conf.ts)
  exclude: ["./features/tools/**/*.feature"],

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
                // Headed by default; CI sets HEADLESS=true
                ...(process.env.HEADLESS === "true" ? ["--headless"] : []),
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
  baseUrl: process.env.BASE_URL || "https://www.saucedemo.com",
  waitforTimeout: 10000,
  connectionRetryTimeout: 120000,
  connectionRetryCount: 3,

  services: [
    [
      "visual",
      {
        // Reference images. Created automatically the first time a screenshot step runs;
        // commit them from the machine/CI the suite normally runs on.
        // Fonts render differently per OS: Windows baselines sit in visual-baseline/, others in
        // a folder named after the platform (visual-baseline/linux is what CI compares with).
        baselineFolder: path.join(__dirname, "visual-baseline", process.platform === "win32" ? "" : process.platform),
        // Actual + diff images from each run (git-ignored). Look in .tmp/visual/diff on a failure.
        screenshotPath: path.join(__dirname, ".tmp", "visual"),
        // Viewport size is part of the name, so headless and headed runs keep separate baselines.
        formatImageName: "{tag}-{browserName}-{width}x{height}",
        // Not on CI: there a missing baseline must fail instead of passing unnoticed.
        autoSaveBaseline: !process.env.CI,
        // Keep every run's screenshot so it can be attached to the Allure report
        alwaysSaveActualImage: true,
        disableCSSAnimation: true,
        hideScrollBars: true,
        waitForFontsLoaded: true,
      },
    ],
  ],

  framework: "cucumber",
  cucumberOpts: {
    require: stepDefinitions,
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
