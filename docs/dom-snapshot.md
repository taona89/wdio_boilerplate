# DOM snapshot tools

These tools take a snapshot of a page's DOM and turn it into a **selector map**. For each element on the page, the map lists CSS and XPath selectors, most stable first. Every selector is run against the live page and labelled with how many elements it matched, so you know which ones are safe to use.

| You want to… | Use |
|---|---|
| Get selectors for one page | `npm run analyse` |
| Get selectors while you click around, plus assertions for text you highlight | `npm run record` |
| Take a snapshot from inside your own test | `analyseCurrentPage()` + `writeSelectorMap()` |
| Get suggestions from saved HTML, with no browser | `scrubDom()` + `suggestSelectors()` |
| Check the tools still work | `npm run test:tools` |

The code is in three files:

- [`utils/domAnalyser.ts`](../utils/domAnalyser.ts) scrubs the HTML and suggests selectors. It runs in Node and needs no browser.
- [`utils/analysePageSelectors.ts`](../utils/analysePageSelectors.ts) opens pages, captures the DOM, checks the selectors and writes the map.
- [`utils/recordSession.ts`](../utils/recordSession.ts) is the interactive recorder.

---

## How a snapshot is made

```
capturePageDom()  →  scrubDom()  →  suggestSelectors()  →  checkSelectors()  →  writeSelectorMap()
   in browser         in Node        in Node (jsdom)        in browser            JSON file
```

1. **Capture.** Takes the `outerHTML` of the page. If the page has an app iframe (`iframe:not([id*="ifr"])`), it captures that iframe instead. TinyMCE editor frames, whose ids contain `ifr`, are ignored.
2. **Scrub.** Removes `<script>` and `<style>` blocks. Inline images (`data:image/...;base64,...`) are replaced with `[BASE64_IMG_REMOVED]`.
3. **Suggest.** Parses the scrubbed HTML with jsdom and builds a ranked list of selectors for each element. See [What gets suggested](#what-gets-suggested).
4. **Check.** Runs every suggestion against the live page (inside the iframe when the capture came from one) and counts what it matches.
5. **Write.** Saves the map as JSON.

---

## Analyse one page: `npm run analyse`

This opens a page, optionally logs in and clicks through a menu path, then writes a selector map. It also prints the best selector for each element to the console.

It runs [`features/tools/analyse-page.feature`](../features/tools/analyse-page.feature) with `wdio.tools.conf.ts`. That config uses the browser settings from `wdio.conf.ts`, but skips the screenshot comparison and Allure.

| Variable | Purpose | Default |
|---|---|---|
| `ANALYSE_URL` | Page to open. Either a full URL or a path relative to `BASE_URL`. | `/`, which is `BASE_URL` |
| `ANALYSE_USER` | Log in as this user before capturing. Uses `LoginPage` and its self-healing selectors. | Don't log in |
| `ANALYSE_PASS` | Password for `ANALYSE_USER` | (empty) |
| `ANALYSE_NAV` | Texts to click in order before capturing, separated by `>` | Click nothing |
| `ANALYSE_OUT` | Output file | `screenshots/maintenance/selector-map-<timestamp>.json` |

PowerShell:

```powershell
# The login page
npm run analyse

# The inventory page (log in first)
$env:ANALYSE_USER="standard_user"; $env:ANALYSE_PASS="secret_sauce"; npm run analyse

# A product page: with the login variables above still set, click the product, then "Add to cart"
$env:ANALYSE_NAV="Sauce Labs Backpack > Add to cart"; npm run analyse

# Save to a fixed file
$env:ANALYSE_OUT="screenshots/maintenance/product-page.json"; npm run analyse

# Clear the variables afterwards (PowerShell keeps them for the rest of the session)
Remove-Item Env:ANALYSE_*
```

bash (macOS/Linux):

```bash
ANALYSE_USER=standard_user ANALYSE_PASS=secret_sauce npm run analyse
```

**How `ANALYSE_NAV` clicks:** for each step, it clicks the first *displayed* `a`, `span`, `div`, `li` or `button` whose text equals the step text, ignoring extra whitespace. Text containing quotes or apostrophes is handled. After each click it waits for the page to finish loading.

**Console output**, one line per element with its first unique selector:

```
[Analyser] https://www.saucedemo.com/ (main document): 7 elements
  Username                                 [data-test="username"]
  Password                                 [data-test="password"]
  login-button                             [data-test="login-button"]
  login-container                          [data-test="login-container"]
  login-credentials-container              [data-test="login-credentials-container"]
  login-credentials                        [data-test="login-credentials"]
  login-password                           [data-test="login-password"]
```

> If any suggestion is invalid or matches nothing, the run fails at the step *"every suggested selector should be valid and match at least one element"*. That step lists each broken selector, and **the map is not written**. This should only happen when the page changes between the capture and the check, for example while it is still loading. Run it again, and if it keeps failing, treat it as a bug in `domAnalyser.ts`.

---

## Reading the selector map

```json
{
  "url": "https://www.saucedemo.com/inventory.html",
  "capturedFrom": "main document",
  "capturedAt": "2026-11-11T12:12:08.057Z",
  "elements": [
    {
      "element": "View details for Sauce Labs Backpack",
      "source": "standard",
      "suggestions": [
        { "selector": "[data-test=\"item-4-img-link\"]", "matches": 1 },
        { "selector": "#item_4_img_link", "matches": 1 },
        { "selector": "a[aria-label=\"View details for Sauce Labs Backpack\"]", "matches": 2 },
        { "selector": "//a[@data-test='item-4-img-link']", "matches": 1 }
      ]
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `url` | The page URL at capture time |
| `capturedFrom` | `main document`, or `main app iframe` when the page has an app iframe. Selectors from an iframe only work after `browser.switchFrame()` into it. |
| `elements[].element` | A readable name for the element. It is **not unique**; see below. |
| `elements[].source` | Which rule found the element; see below |
| `suggestions[].selector` | A CSS selector, or an XPath when it starts with `/` |
| `suggestions[].matches` | How many elements it matched on the live page |

### `matches`: which selector to use

| `matches` | Meaning | Use it? |
|---|---|---|
| `1` | Finds exactly one element | **Yes.** Take the first one in the list. |
| `2` or more | Also finds other elements. In the example above, the image link and the title link share an `aria-label`. | No, unless you want all of them (`$$`) |
| `0` | Finds nothing. The page changed between capture and check. | No. Re-run. |
| `-1` | Not a valid selector | No. Report it as a bug. |

Suggestions are ordered most stable first, so **the first suggestion with `"matches": 1` is usually the one to use**. The counts only hold for the page as it was captured. A selector that is unique on a cart with one item may match several on a cart with three.

### `element`: how the name is chosen

The name is the first of these the element has: `aria-label`, `name`, test-hook value, `id`, `placeholder`, `title`. Failing those, buttons and links get `tag "text"`, submit inputs get `input "value"`, and anything else gets `[role=x]` or the tag name.

Several elements can share a name. The inventory page has two entries called *View details for Sauce Labs Backpack*: the image link and the title link. Tell them apart by their selectors.

### `source`

| `source` | What it covers |
|---|---|
| `standard` | Interactive elements: `input` (except hidden ones), `button`, `select`, `textarea`, `a[href]`, and the ARIA roles `button`, `link`, `combobox`, `checkbox`, `radio`, `tab`, `menuitem`, `switch` and `option` |
| `test-id` | Any other element with a test hook, such as page titles, error messages and containers. These are useful for assertions. |
| `dojo-widget` | A Dojo widget container (`[widgetid]`) |
| `dojo-attach-point` | An `input`, `select` or `textarea` with `data-dojo-attach-point`, scoped to its widget when it is inside one |

---

## What gets suggested

For each element, the suggestions are listed in this order. Anything the element lacks is skipped.

| # | Based on | Example |
|---|---|---|
| 1 | **Test hook**: the first of `data-testid`, `data-test`, `data-test-id`, `data-qa`, `data-cy` | `[data-test="username"]` |
| 2 | **id**. If the id contains characters that aren't allowed after `#`, the attribute form is used instead. Ids that start with a digit or `mui-` are skipped because they change on every render. | `#user-name` · `input[id="first.name"]` |
| 3 | **name** | `input[name="user-name"]` |
| 4 | **aria-label** | `input[aria-label="Username"]` |
| 5 | **placeholder** | `input[placeholder="Username"]` |
| 6 | **title** | `button[title="Say \"hi\""]` |
| 7 | **href** (links only, not `#`) | `a[href="#help"]` |
| 8 | **XPath** of the best of test hook, id and name | `//input[@data-test='username']` |
| 9 | **Label text**: a `<label for>` pointing at the element, or a `<label>` wrapping it | `//input[@id=//label[normalize-space()='Email']/@for]` · `//label[normalize-space()='Email']//input` |
| 10 | **Visible text** of buttons, links and button-like roles (60 characters or fewer) | `//button[normalize-space()='Open Menu']` |
| 11 | **Value** of a submit, button or reset `<input>` | `//input[@type='submit'][@value='Login']` |

Dojo widgets get `//*[@widgetid='…']` and `[widgetid="…"]`. When they have an `aria-labelledby`, they also get a selector based on their label's text: `//*[@widgetid][@aria-labelledby=//*[normalize-space()='Status']/@id]`.

**Quotes are always handled.** CSS values are escaped, and XPath text uses whichever quote type the text doesn't contain. Text containing both is built with `concat()`:

| Text | XPath literal |
|---|---|
| `Email` | `'Email'` |
| `Don't save` | `"Don't save"` |
| `It's a "test"` | `concat('It', "'", 's a "test"')` |

**Prefer attribute selectors (rows 1–8) over text selectors (rows 9–11).** Text-based XPaths break when the wording changes or the app is translated.

**Skipped elements:** controls that appear on every page of the app are left out. They are listed in `SYSTEM_ID_BLOCKLIST` and `SYSTEM_CLASS_BLOCKLIST` at the top of `domAnalyser.ts`. That list currently holds the Dojo auto-logout menu and the dialog and tooltip close icons. Add your own app's ids and classes there.

---

## Record while you browse: `npm run record`

The recorder opens Chrome and watches while you use the site by hand:

- **Every page you visit** gets a selector map, in the same format as `npm run analyse`.
- **Any text you highlight** with the mouse is saved with a selector and an assertion you can paste into a test.

```powershell
npm run record                                                                   # starts on BASE_URL
$env:ANALYSE_USER="standard_user"; $env:ANALYSE_PASS="secret_sauce"; npm run record    # logs in first
$env:ANALYSE_URL="https://www.saucedemo.com/cart.html"; npm run record                  # another page (full URL only)
```

Press **Ctrl+C** in the terminal to stop. That saves `selections.json` and closes Chrome. Closing the Chrome window does not stop the recorder.

Files go to `screenshots/maintenance/session-<timestamp>/`, which is git-ignored:

```
session-2026-11-11T12-12-02-690Z/
├── selectors-https-www-saucedemo-com-inventory-html.json   # one per page visited
├── selectors-https-www-saucedemo-com-cart-html.json
└── selections.json                                         # every text you highlighted
```

`selections.json` is rewritten after every highlight, so nothing is lost if the process is killed:

```json
[
  {
    "text": "Epic sadface: Username is required",
    "element": "[data-test=\"error\"]",
    "tag": "h3",
    "url": "https://www.saucedemo.com/",
    "assertion": "await expect($(\"[data-test=\\\"error\\\"]\")).toHaveText(expect.stringContaining(\"Epic sadface: Username is required\"))"
  }
]
```

The terminal shows the assertion unescaped, ready to paste into a step definition:

```ts
await expect($("[data-test=\"error\"]")).toHaveText(expect.stringContaining("Epic sadface: Username is required"))
```

**How the selector for highlighted text is chosen.** The recorder looks at the element that directly contains the text and uses, in order:

1. its test hook: `[data-test="error"]`
2. its id
3. its `name`
4. an XPath to the innermost element of that tag containing the text:

```
//h4[contains(normalize-space(), 'Accepted usernames are:')][not(.//h4[contains(normalize-space(), 'Accepted usernames are:')])]
```

It only looks at that one element, not its parents. To get a test-hook selector, highlight text inside the element that carries the hook.

**Other behaviour:**

- The recorder checks the page every 0.6 s. When the URL changes, it waits 1.5 s for the page to load, then takes a snapshot.
- Each URL is snapshotted once, so going back to a page doesn't overwrite its map. A different query string or `#hash` counts as a new page.
- Text highlighted inside an app iframe is recorded too.
- The recorder doesn't use `wdio.conf.ts`. It starts its own visible Chrome window at 1920×1080. `ANALYSE_NAV` and `ANALYSE_OUT` are ignored.

---

## Using the functions in your own code

### Inside a test

Inside a test, the WebdriverIO `browser` is available. The functions default to the global `browser`, or take one as their last argument.

```ts
import { When } from '@wdio/cucumber-framework';
import { analyseCurrentPage, summariseSelectorMap, writeSelectorMap } from '../utils/analysePageSelectors.js';

When(/^I take a DOM snapshot of the page$/, async () => {
  const { capture, entries } = await analyseCurrentPage();
  console.log(summariseSelectorMap(entries).join('\n'));
  const file = writeSelectorMap(capture, entries); // screenshots/maintenance/selector-map-<timestamp>.json
  console.log(`Selector map → ${file}`);
});
```

To find the best selector for one element:

```ts
const { entries } = await analyseCurrentPage();
const username = entries.find((e) => e.element === 'Username');
const best = username?.suggestions.find((s) => s.matches === 1)?.selector; // '[data-test="username"]'
```

### Without a browser

This works on saved HTML. The suggestions are **not checked** (there are no `matches` counts), because there is no live page to check them against.

```ts
import { readFileSync } from 'node:fs';
import { scrubDom, suggestSelectors } from './utils/domAnalyser.js';

const suggestions = suggestSelectors(scrubDom(readFileSync('page.html', 'utf8')));
// [{ element: 'Username', source: 'standard', suggestions: ['[data-test="username"]', '#user-name', ...] }, ...]
```

### Function reference

**`utils/domAnalyser.ts`** (Node only, no browser)

| Function | Returns |
|---|---|
| `scrubDom(rawHtml)` | The HTML without scripts, styles and inline image data |
| `suggestSelectors(scrubbedHtml)` | `SelectorSuggestion[]`, i.e. `{ element, source, suggestions: string[] }`, unchecked |
| `cssString(value)` | A quoted, escaped CSS string: `"Say \"hi\""` |
| `cssIdSelector(id, tag)` | `#id`, or `tag[id="…"]` for ids that aren't valid after `#` |
| `xpathLiteral(value)` | A valid XPath string literal for any text |
| `normalizeSpace(text)` | Text with whitespace collapsed the way XPath `normalize-space()` does it |
| `isXPath(selector)` | `true` when the selector starts with `/` or `(` |
| `TEST_ID_ATTRIBUTES` | The test-hook attributes, in priority order |

**`utils/analysePageSelectors.ts`** (needs a browser; `b` defaults to the global `browser`)

| Function | Does |
|---|---|
| `openPage(url, b?)` | Opens the URL and waits until the page has loaded |
| `login(username, password)` | Logs in with `LoginPage` (global `browser` only) |
| `followMenuPath(navPath, b?)` | Clicks each `>` separated text in turn |
| `capturePageDom(b?)` | `{ url, capturedFrom, html }` from the app iframe or the document |
| `checkSelectors(suggestions, capturedFrom, b?)` | `SelectorMapEntry[]`: each suggestion with `matches` and `firstMatchIndex` |
| `analyseCurrentPage(b?)` | Capture, scrub, suggest and check in one call: `{ capture, scrubbed, entries }` |
| `writeSelectorMap(capture, entries, outFile?)` | Writes the JSON and returns its path |
| `summariseSelectorMap(entries)` | One console line per element |
| `analyseSettingsFromEnv()` | The `ANALYSE_*` variables as `{ url, username, password, navPath, outFile }` |

`firstMatchIndex` is the position of the first matched element in the page, and is only kept in memory. If two selectors with `matches: 1` have the same `firstMatchIndex`, they find the same element.

**`utils/recordSession.ts`** (importing it does not start the recorder)

| Function | Does |
|---|---|
| `injectAndDrain(b)` | Installs the highlight listener (in the page and the app iframe) and returns the highlights recorded since the last call |
| `selectorForSelection(event)` | The selector for a highlight: test hook → id → name → text XPath |
| `toTextSelection(event, url)` | `{ text, element, tag, url, assertion }` |
| `captureDom(b, label, outDir)` | Writes `selectors-<label>.json` to `outDir` and returns its path |

---

## Tests for the tools: `npm run test:tools`

These tests run [`features/tools/`](../features/tools/) with `wdio.tools.conf.ts`. They are not part of `npm test`.

| Feature | Tag | Checks |
|---|---|---|
| `dom-analyser.feature` | `@dom-analyser` | A fixture page full of tricky markup, plus the Swag Labs login, inventory and product pages. Checks that scripts, styles and images are scrubbed, that every selector is valid and matches, that each element's unique selectors all find the same element, and that specific expected selectors are present. |
| `dom-recorder.feature` | `@dom-recorder` | Highlights text, checks the selector, then runs the generated assertion on the page to prove it passes. Also checks a recorder snapshot is written. |
| `analyse-page.feature` | `@analyse` | The `npm run analyse` tool itself |

The fixture page, [`features/tools/fixtures/analyser-fixture.html`](../features/tools/fixtures/analyser-fixture.html), contains:

- ids like `first.name` and `last:name`
- labels with quotes and apostrophes
- a wrapping label
- a `role="button"` div
- a submit input
- two links with the same text
- a Dojo widget
- an inline base64 image

To run one feature:

```powershell
npx wdio run wdio.tools.conf.ts --spec features/tools/dom-recorder.feature
```

**When you change `domAnalyser.ts`:**

1. Add the markup that caused the problem to the fixture page.
2. Add the selector you expect to the table in the first scenario of `dom-analyser.feature`.
3. Run `npm run test:tools`.

---

## Limitations

- **Shadow DOM isn't captured.** `outerHTML` doesn't include shadow roots, so elements inside web components' shadow DOM aren't listed.
- **One iframe only.** Only the first iframe matching `iframe:not([id*="ifr"])` is captured, and iframes nested inside it aren't followed.
- **Counts reflect the page at capture time.** See [`matches`](#matches-which-selector-to-use).
- **The element name isn't unique.** See [`element`](#element-how-the-name-is-chosen).
- **The recorder is Chrome only** and always opens a visible window.
