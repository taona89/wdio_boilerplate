@tools @dom-analyser
Feature: DOM selector analyser
  The analyser captures a page's DOM, strips scripts, styles and inline images, and suggests CSS and
  XPath selectors for each interactive element and anything with a test hook (data-test, data-qa, ...).
  Every suggestion is run against the live page to check it is valid and finds the right element.

  Scenario: tricky markup gets valid, correctly quoted selectors
    Given the analyser fixture page is open
    When the analyser captures the page DOM
    Then the scrubbed DOM should not contain scripts, styles or inline image data
    And every suggested selector should be valid and match at least one element
    And each element's unique selectors should all find the same element
    And the selector map should include these unique selectors:
      | selector                                                             |
      | input[id="first.name"]                                               |
      | //input[@id=//label[normalize-space()='First "nick" name']/@for]     |
      | input[id="last:name"]                                                |
      | //input[@id=//label[normalize-space()="O'Brien's surname"]/@for]     |
      | [data-qa="email"]                                                    |
      | //label[normalize-space()='Email']//input                            |
      | //button[normalize-space()='Greet']                                  |
      | button[aria-label="Close dialog"]                                    |
      | //div[normalize-space()="Don't save"]                                |
      | //input[@type='submit'][@value='Save draft']                         |
      | a[href="#help"]                                                      |
      | a[href="#help-footer"]                                               |
      | [data-test="page-title"]                                             |
      | //*[@widgetid='dijit_form_Select_0']                                 |
      | //*[@widgetid][@aria-labelledby=//*[normalize-space()='Status']/@id] |
      | //*[@widgetid='dijit_form_Select_0']//input[@data-dojo-attach-point='focusNode'] |

  Scenario: the Swag Labs login page
    Given the analyser has opened the page "/"
    When the analyser captures the page DOM
    Then every suggested selector should be valid and match at least one element
    And each element's unique selectors should all find the same element
    And the selector map should include these unique selectors:
      | selector                                     |
      | [data-test="username"]                       |
      | #user-name                                   |
      | //input[@data-test='username']               |
      | [data-test="password"]                       |
      | [data-test="login-button"]                   |
      | //input[@type='submit'][@value='Login']      |
      | [data-test="login-credentials"]              |
    And the selector map should be written to a file

  Scenario: the inventory page after logging in
    Given the analyser has opened the page "/"
    And the analyser has logged in as "standard_user" with password "secret_sauce"
    When the analyser captures the page DOM
    Then every suggested selector should be valid and match at least one element
    And each element's unique selectors should all find the same element
    And the selector map should include these unique selectors:
      | selector                                         |
      | [data-test="add-to-cart-sauce-labs-backpack"]    |
      | //button[@data-test='add-to-cart-sauce-labs-backpack'] |
      | [data-test="product-sort-container"]             |
      | #react-burger-menu-btn                           |
      | //button[normalize-space()='Open Menu']          |
      | [data-test="shopping-cart-link"]                 |
      | [data-test="title"]                              |

  Scenario: following a menu path before capturing
    Given the analyser has opened the page "/"
    And the analyser has logged in as "standard_user" with password "secret_sauce"
    And the analyser has followed the menu path "Sauce Labs Backpack > Add to cart"
    When the analyser captures the page DOM
    Then the page should be "/inventory-item.html?id=4"
    And every suggested selector should be valid and match at least one element
    And the selector map should include these unique selectors:
      | selector                           |
      | [data-test="remove"]               |
      | [data-test="back-to-products"]     |
      | [data-test="shopping-cart-badge"]  |
