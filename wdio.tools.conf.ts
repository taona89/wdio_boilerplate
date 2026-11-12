import type { Options } from "@wdio/types";
import { config as baseConfig } from "./wdio.conf.js";

/**
 * Runs the DOM tooling features in features/tools:
 *   npm run test:tools   all of them (analyser + recorder checks)
 *   npm run analyse      only analyse-page.feature, the selector-map tool (configured with ANALYSE_* env vars)
 */
export const config: Options.Testrunner = {
  ...baseConfig,
  specs: ["./features/tools/**/*.feature"],
  exclude: [],
  maxInstances: 1,
  // No screenshot comparison, and keep tool runs out of the Allure results
  services: [],
  reporters: ["spec"],
};
