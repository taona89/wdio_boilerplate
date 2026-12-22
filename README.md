# WDIO Boilerplate — Swag Labs Demo Test Suite

[![WebdriverIO tests](https://github.com/taona89/wdio_boilerplate/actions/workflows/wdio.yml/badge.svg)](https://github.com/taona89/wdio_boilerplate/actions/workflows/wdio.yml)

WebdriverIO v9 test framework with Cucumber BDD, Allure reporting, and a Model Context Protocol (MCP) server for AI-assisted browser automation. Targets the public [Swag Labs demo shop](https://www.saucedemo.com), a site built for test automation practice, so the suite runs without any internal system or private credentials.

## Stack

| Layer | Technology |
|---|---|
| Test runner | WebdriverIO v9 (`@wdio/cli`) |
| Framework | Cucumber BDD (`@wdio/cucumber-framework`, `@cucumber/cucumber` v11) |
| Reporting | Allure (`@wdio/allure-reporter`, `allure-commandline`) |
| Language | TypeScript 5 (ES2022, NodeNext modules) |
| AI integration | Model Context Protocol (`@modelcontextprotocol/sdk`) |
| Browser | Chrome, Firefox |

## Why TypeScript over JavaScript

| Concern | JavaScript | TypeScript |
|---|---|---|
| Selector mistakes | Silent at runtime | Caught at compile time |
| Refactoring | Find-and-replace risk | IDE renames propagate safely |
| Page object contracts | Duck-typed, anything goes | Methods and return types are enforced |
| WDIO type support | No autocomplete | Full `@wdio/globals` type definitions |
| Team onboarding | Mental model in your head | Types serve as inline documentation |

In a test suite, silent bugs are the most dangerous kind — a mistyped method name or wrong argument type causes a test to pass or fail for the wrong reason. TypeScript catches these before the browser even opens. WDIO v9 ships first-class TypeScript support with `transpileOnly` compilation, so there is no build step overhead: `ts-node` compiles on the fly during `npm test`.

## Prerequisites

- Node.js >= 20.17.0 (tested on v22.8.0)
- Chrome installed (WebdriverIO v9 manages ChromeDriver automatically)
- Java (required only to open Allure HTML reports — `allure open`)

## Setup

```bash
npm install
cp .env.example .env
```

`.env.example` is pre-filled with the demo site URL and its public demo credentials, so the suite runs as-is. Edit `.env` to point at a different application.

### Demo users

The site publishes its test users on the login page. All use the password `secret_sauce`:

| Username | Behaviour |
|---|---|
| `standard_user` | Normal user — logs in |
| `problem_user` | Logs in (the site then shows deliberately broken UI) |
| `locked_out_user` | Login is rejected: "Sorry, this user has been locked out." |

## Environment variables

| Variable | Description |
|---|---|
| `BASE_URL` | Application URL — set in `.env` |
| `BROWSER` | Browser to use — `chrome` (default) or `firefox` |
| `HEADLESS` | `true` runs Chrome without a window (default: `false`; CI uses `true`) |
| `TAGS` | Cucumber tag expression for filtering — leave blank to run all |
| `USERNAME_AUTO` | Default username used by `loginSuite()` |
| `PASSWORD_AUTO` | Default password used by `loginSuite()` |
| `WAIT_TIME` | Global element wait timeout in ms (default: `30000`) |
| `VISUAL_TOLERANCE` | Max % of pixels allowed to differ in screenshot comparisons (default: `0`, pixel-exact) |

## Running tests

```bash
# Run all scenarios
npm test

# Run on a specific browser
npm run test:chrome
npm run test:firefox
```

### Filtering by tag

**Windows (PowerShell):**
```powershell
$env:TAGS="@smoke"; npm test
$env:TAGS="@smoke and not @regression"; npm test
```

**Linux / macOS:**
```bash
TAGS="@smoke" npm test
TAGS="@smoke and not @regression" npm test
```

### Available tags

| Tag | Scope |
|---|---|
| `@smoke` | Happy-path login — valid credentials |
| `@regression` | All login scenarios including negative cases |
| `@self-healing` | Self-healing locator scenarios |
| `@test` | All scenarios |

## Allure reports

```bash
# Generate report from latest run
npm run allure:generate

# Open the generated HTML report (requires Java)
npm run allure:open

# Generate + open in one command
npm run report

# Live-serve results as they stream in during a run
npm run allure:serve
```

Reports are written to `allure-results/` and rendered to `allure-report/`.  
Screenshots are automatically captured on step failure via the `afterStep` hook.

## Visual (screenshot) comparison

Every scenario ends with a screenshot check:

```gherkin
And the page should match the screenshot baseline "<screenshot>"
```

The step waits for images to finish loading, screenshots the visible page and compares it with `visual-baseline/<screenshot>-<browser>-<width>x<height>.png` using [`@wdio/visual-service`](https://webdriver.io/docs/visual-testing). Each example row names its own baseline in the `screenshot` column.

- **First run** — no baseline exists yet, so the screenshot is saved as the baseline and the step passes. Review the images, then commit `visual-baseline/`.
- **Later runs** — the step fails when more than `VISUAL_TOLERANCE` % of pixels differ (default `0`). A different error message changes only ~0.1% of the screen, so keep the tolerance very small.
- **In the Allure report** — every screenshot step has the run's screenshot attached. A failing step also has the baseline and the diff (changed pixels highlighted in magenta) attached, and is marked failed.
- **On disk** — diffs are written to `.tmp/visual/diff/` and each run's screenshots to `.tmp/visual/actual/`.
- **Intended UI change** — delete the affected PNGs from `visual-baseline/` and re-run, or recreate every baseline with `npm run visual:update`. Commit the new images.

Windows baselines sit in `visual-baseline/`, Linux ones in `visual-baseline/linux/`. On CI a missing baseline fails the step instead of being created. To recreate the Linux set, run the **Update visual baselines** workflow from the Actions tab: it commits the new images to the branch you pick.

Rendering differs between operating systems, browsers, browser versions and headless vs. headed mode, so generate and commit baselines on the machine or CI image the suite normally runs on. The window size is part of each file name, so headless and headed runs keep separate baselines.

## Self-healing locators

`LoginPage` finds the login form's elements through `utils/selfHealingElement.ts`, using ranked selectors from `loginSelectors` (most stable first: `data-test` hook → `id` → `name` → placeholder/type):

```typescript
const button = await selfHealing.resolve('Login button', loginSelectors.loginButton);
```

`resolve()` polls all the selectors and uses the most stable one that matches. If that isn't the first, the element was **healed**: the test carries on, and the heal is

- printed as a `[SelfHealing] Healed ...` warning,
- appended to `screenshots/maintenance/healing-log.jsonl` (git-ignored) — fix the broken selector it names,
- attached to the step in the Allure report.

If no selector matches within 10 s, it fails with an error naming the element and every selector tried. `features/self-healing/self-healing.feature` (tag `@self-healing`) tests this by stripping attributes from the live login form before logging in.

## DOM tools: selector analyser and recorder

Two tools generate CSS and XPath selectors for you, most stable first: test hook (`data-testid`, `data-test`, `data-qa`, `data-cy`) → `id` → `name` → `aria-label` / placeholder / title → `href` → label- and text-based XPath. Every suggestion is run against the live page and labelled with how many elements it matches, so pick one with `"matches": 1`.

The full guide, covering the map format, selector rules, the recorder, and using the functions in your own steps, is in [docs/dom-snapshot.md](docs/dom-snapshot.md).

### Analyse one page — `npm run analyse`

Opens a page, optionally logs in and clicks through a menu path, then writes a selector map to `screenshots/maintenance/selector-map-<timestamp>.json` and prints the best selector per element.

| Variable | Purpose |
|---|---|
| `ANALYSE_URL` | Page to open (default: `BASE_URL`) |
| `ANALYSE_USER` / `ANALYSE_PASS` | Log in first with these credentials (default: don't log in) |
| `ANALYSE_NAV` | `>` separated texts to click before capturing, e.g. `Sauce Labs Backpack > Add to cart` |
| `ANALYSE_OUT` | Output file (default: `screenshots/maintenance/selector-map-<timestamp>.json`) |

```powershell
npm run analyse                                                                  # login page
$env:ANALYSE_USER="standard_user"; $env:ANALYSE_PASS="secret_sauce"; npm run analyse   # inventory page
$env:ANALYSE_NAV="Sauce Labs Backpack > Add to cart"; npm run analyse            # ...then a product page
```

PowerShell keeps `$env:` values for the rest of the terminal session; clear them with `Remove-Item Env:ANALYSE_*`.

```json
{
  "element": "Username",
  "source": "standard",
  "suggestions": [
    { "selector": "[data-test=\"username\"]", "matches": 1 },
    { "selector": "#user-name", "matches": 1 },
    { "selector": "//input[@data-test='username']", "matches": 1 }
  ]
}
```

### Record while you browse — `npm run record`

Opens Chrome (logging in when `ANALYSE_USER` is set) and watches while you navigate by hand:

- every page you visit gets a selector map (`selectors-<page>.json`);
- any text you **highlight** is saved with a selector and a ready-to-paste assertion (`selections.json`), e.g.
  `await expect($("[data-test=\"error\"]")).toHaveText(expect.stringContaining("Epic sadface: Username is required"))`.

Files go to `screenshots/maintenance/session-<timestamp>/` (git-ignored). Press `Ctrl+C` to stop.

### Tests for the tools — `npm run test:tools`

`features/tools/` (run with `wdio.tools.conf.ts`, not part of `npm test`):

- `dom-analyser.feature` — a fixture page full of tricky markup (quotes, apostrophes, ids like `first.name`, Dojo widgets, inline images) plus the Swag Labs login, inventory and product pages. Checks every suggested selector is valid, matches the page, and that all unique selectors for an element find the same element.
- `dom-recorder.feature` — highlights text on the page, then runs the recorder's generated assertion to prove it works.
- `analyse-page.feature` — the `npm run analyse` tool itself.

## Project structure

```
wdio_boilerplate/
├── .github/workflows/
│   ├── wdio.yml                    # Runs the suite and publishes the Allure results
│   └── update-visual-baselines.yml # Recreates the Linux baselines on demand
├── docs/
│   └── dom-snapshot.md             # Guide to the DOM snapshot tools (analyser, recorder)
├── features/
│   ├── login/
│   │   └── login.feature           # Login scenarios (smoke, regression, edge cases)
│   ├── self-healing/
│   │   └── self-healing.feature    # Self-healing locator scenarios
│   └── tools/                      # DOM analyser/recorder (npm run test:tools, npm run analyse)
│       ├── analyse-page.feature
│       ├── dom-analyser.feature
│       ├── dom-recorder.feature
│       └── fixtures/analyser-fixture.html
├── step-definitions/
│   ├── dom-tools.steps.ts
│   ├── login.steps.ts
│   └── self-healing.steps.ts
├── pages/                          # Page Object Model
│   ├── BasePage.ts                 # Abstract base: open, waitForPageLoad, screenshot
│   └── LoginPage.ts                # Selectors + actions for the Swag Labs login page
├── utils/
│   ├── config.ts                   # Typed config object — reads from .env
│   ├── genericFunctions.ts         # Shared helpers: waitForSpinner, click, inputText, verify
│   ├── allure-helper.ts            # AllureHelper static wrapper
│   ├── wait-helper.ts              # WaitHelper: waitForUrl, waitForPageTitle, pause
│   ├── visual-helper.ts            # Screenshot comparison + Allure attachments
│   ├── selfHealingElement.ts       # Ranked-selector element lookup that logs heals
│   ├── domAnalyser.ts              # Scrubs a DOM and suggests CSS/XPath selectors
│   ├── analysePageSelectors.ts     # Captures a page, checks the selectors, writes the map
│   ├── recordSession.ts            # Interactive recorder (npm run record)
│   └── performanceBaseline.ts      # Stores/compares performance metrics against baselines
├── mcp/
│   └── wdio-mcp-server.ts          # MCP server (14 browser tools over stdio)
├── visual-baseline/                # Screenshot baselines, one PNG per scenario row (commit these)
│   └── linux/                      # The set CI compares with; the rest are for Windows
├── .tmp/visual/                    # Actual + diff screenshots from the last run (not committed)
├── .env                            # Local environment config (not committed)
├── .env.example                    # Template — copy to .env and fill in values
├── LICENSE                         # MIT
├── package.json
├── tsconfig.json
├── wdio.conf.ts                    # WDIO runner configuration (npm test)
└── wdio.tools.conf.ts              # Runner configuration for features/tools
```

## Continuous integration

`.github/workflows/wdio.yml` runs the suite in headless Chrome on every push to the default branch, on pull requests and on demand. Changes to documents alone do not start a run. Each run uploads the Allure results and report as an artifact. Runs on the default branch also publish them to the `ci-results` branch: raw results in `allure-results/`, the HTML report in `allure-report/`.

## Page Object Model

All pages extend `BasePage`, which provides:

- `open()` — navigates to `baseUrl + this.url`
- `waitForPageLoad(timeout?)` — polls `document.readyState === "complete"`
- `getTitle()` — returns `browser.getTitle()`
- `takeScreenshot(name?)` — returns base64 screenshot data
- `scrollToElement(selector)` — scrolls an element into view

### LoginPage

Covers the login lifecycle for Swag Labs:

| Member | Description |
|---|---|
| `login(username, password)` | Fills credentials and clicks Login |
| `loginSuite()` | Same as `login()` but reads credentials from `config` (`.env`) |
| `logout()` | Opens the burger menu and clicks Logout |
| `errorMessage` | The `[data-test="error"]` banner shown on a failed login |

Page objects use a default export singleton:

```typescript
import LoginPage from '../pages/LoginPage.js';

await LoginPage.open();
await LoginPage.login('standard_user', 'secret_sauce');
```

## Utilities

### GenericFunctions (`utils/genericFunctions.ts`)

Shared browser helpers used across page objects and step definitions:

```typescript
await genericFunction.waitForSpinner()                       // waits for loading indicator to disappear
await genericFunction.clickElement(element)                  // click wrapper
await genericFunction.inputText(element, 'text')             // setValue wrapper
await genericFunction.verifyElementIsVisible(element)        // waitForDisplayed with 10s timeout
genericFunction.imgLoading                                   // loading spinner element
```

### Config (`utils/config.ts`)

Typed access to environment variables:

```typescript
import config from '../utils/config.js';

config.BaseUrl       // BASE_URL
config.Wait_time     // WAIT_TIME (number)
config.UsernameAuto  // USERNAME_AUTO
config.PasswordAuto  // PASSWORD_AUTO
```

### AllureHelper (`utils/allure-helper.ts`)

Static wrappers around `@wdio/allure-reporter`:

```typescript
AllureHelper.addFeature("Login")
AllureHelper.addStory("Successful login")
AllureHelper.addStep("Enter credentials", "passed")
AllureHelper.addAttachment("Response body", jsonString, "application/json")
AllureHelper.addDescription("Test verifies the happy-path login flow")
AllureHelper.startStep("Open login page")
AllureHelper.endStep("passed")
```

### WaitHelper (`utils/wait-helper.ts`)

```typescript
await WaitHelper.waitForUrl("/dashboard")          // polls browser.getUrl()
await WaitHelper.waitForPageTitle("Home")           // polls browser.getTitle()
await WaitHelper.pause(500)                         // browser.pause()
```

## Adding a new feature

1. Create `features/<area>/<name>.feature` with Gherkin scenarios and tags.
2. Create `step-definitions/<name>.steps.ts` — import the page object and implement `Given/When/Then`.
3. Create `pages/<Name>Page.ts` extending `BasePage` if a new page is involved.
4. End each scenario with `And the page should match the screenshot baseline "<name>"`, using a unique name per scenario/example row.

No changes to `wdio.conf.ts` are needed — specs and step definitions are discovered by glob.

## MCP server

The MCP server exposes WebdriverIO browser automation as tools consumable by any MCP-compatible AI assistant. It was used during development to explore the login page and discover real error messages for test scenarios.

### Start the server

```bash
npm run mcp:server
```

### Available tools

| Tool | Description |
|---|---|
| `wdio_start_browser` | Launch a Chrome or Firefox session |
| `wdio_stop_browser` | Close the current session |
| `wdio_navigate` | Navigate to a URL |
| `wdio_click` | Click an element by CSS/XPath selector |
| `wdio_type` | Type text into an input (clears first by default) |
| `wdio_get_text` | Get visible text of an element |
| `wdio_get_page_source` | Return full HTML of the current page |
| `wdio_screenshot` | Save a screenshot; returns the file path |
| `wdio_wait_for` | Wait until an element is displayed |
| `wdio_execute_script` | Run arbitrary JavaScript in the browser |
| `wdio_get_url` | Return the current page URL |
| `wdio_get_title` | Return the current page title |
| `wdio_select` | Select a `<select>` option by visible text |
| `wdio_find_elements` | Return count and text of all matching elements |

## Chrome configuration

The Chrome capability is hardened for stable CI execution:

```
--headless                (only when HEADLESS=true)
--disable-gpu
--no-sandbox
--disable-dev-shm-usage
--window-size=1920,1080
--disable-extensions
--disable-notifications
--force-device-scale-factor=1
--disable-font-subpixel-positioning
--disable-lcd-text
acceptInsecureCerts: true
pageLoadStrategy: "normal"
```

Chrome opens a visible window by default, which suits test development. Set `HEADLESS=true` to hide it.

## npm scripts reference

| Script | Description |
|---|---|
| `npm test` | Run all tests |
| `npm run test:chrome` | Force Chrome |
| `npm run test:firefox` | Force Firefox |
| `npm run mcp:server` | Start the MCP stdio server |
| `npm run allure:generate` | Generate HTML report from `allure-results/` |
| `npm run allure:open` | Open the generated report in a browser |
| `npm run allure:serve` | Live-serve results (no Java required) |
| `npm run report` | `allure:generate` + `allure:open` |
| `npm run visual:update` | Re-run and replace this operating system's screenshot baselines |
| `npm run analyse` | Write a selector map of one page (`ANALYSE_*` variables) |
| `npm run record` | Record selectors and assertions while you browse |
| `npm run test:tools` | Run the DOM tool tests in `features/tools` |
| `npm run clean` | Delete `allure-results/`, `allure-report/`, `.wdio-*`, `.tmp/` |

## License

[MIT](LICENSE)
