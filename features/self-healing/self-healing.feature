Feature: Self-healing locators
  The login page object finds each element with a ranked list of selectors, most stable first.
  If a selector stops matching, the next one is used and the heal is logged, so a front-end
  change (e.g. a removed data-test hook or a renamed id) doesn't immediately break the tests.

  Background:
    Given no user is logged in
    And the user is on the login page

  @test @regression @self-healing
  Scenario: the primary selectors are used when the login form is unchanged
    When the user logs in with username "standard_user" and password "secret_sauce"
    Then the user should see the message "Products"
    And no locators should have been healed
    And the page should match the screenshot baseline "login-success-standard-user"

  @test @regression @self-healing
  Scenario Outline: login still works after the login form loses its "<attributes>" attributes
    Given the login form has lost its "<attributes>" attributes
    When the user logs in with username "standard_user" and password "secret_sauce"
    Then the user should see the message "Products"
    And these locators should have been healed:
      | element        | tier   |
      | Username field | <tier> |
      | Password field | <tier> |
      | Login button   | <tier> |
    And the page should match the screenshot baseline "login-success-standard-user"

    Examples:
      | attributes   | tier |
      | data-test    | 1    |
      | data-test,id | 2    |

  @test @regression @self-healing
  Scenario: login fails with a clear error when every selector for an element is broken
    Given the login form has lost its "data-test,id,name,placeholder" attributes
    When the user tries to log in with username "standard_user" and password "secret_sauce"
    Then the login should fail because no selector matched the "Username field"
    And the page should match the screenshot baseline "self-healing-all-selectors-broken"
