@tools @analyse
Feature: Analyse a page
  `npm run analyse` writes the selector map of one page to screenshots/maintenance/.
  Configure it with environment variables:
    ANALYSE_URL   page to open (default: BASE_URL)
    ANALYSE_USER  log in as this user first (default: don't log in); ANALYSE_PASS is the password
    ANALYSE_NAV   ">" separated texts to click before capturing, e.g. "Sauce Labs Backpack > Add to cart"
    ANALYSE_OUT   output file (default: screenshots/maintenance/selector-map-<timestamp>.json)

  Scenario: capture the selector map of the configured page
    Given the analyser has opened the ANALYSE_URL page
    And the analyser has logged in as ANALYSE_USER, if set
    And the analyser has followed the ANALYSE_NAV menu path, if set
    When the analyser captures the page DOM
    Then every suggested selector should be valid and match at least one element
    And the selector map should be written to a file
