@tools @dom-recorder
Feature: DOM recorder
  `npm run record` opens Chrome and records while you browse: a selector map for each page you visit,
  and a selector plus a ready-to-use assertion for any text you highlight.
  These scenarios check those building blocks on the Swag Labs login page.

  Background:
    Given the analyser has opened the page "/"
    And the recorder is watching the page

  Scenario: highlighted text gets a selector and an assertion that passes
    When the user highlights the text "Accepted usernames are:"
    Then the recorder should capture the highlighted text "Accepted usernames are:"
    And the recorded assertion should pass on the page

  Scenario: highlighted text in an element with a test hook uses the hook
    Given the user logs in with username "" and password ""
    When the user highlights the text "Epic sadface: Username is required"
    Then the recorder should capture the highlighted text "Epic sadface: Username is required"
    And the recorded selector should be '[data-test="error"]'
    And the recorded assertion should pass on the page

  Scenario: the recorder saves a selector map of the page
    When the recorder captures the page as "login page"
    Then the recorder's selector map should list at least 5 elements
