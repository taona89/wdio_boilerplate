Feature: Login

  @test @smoke @regression
  Scenario Outline: log into Swag Labs as <username>

    Given no user is logged in
    And the user is on the login page
    When the user logs in with username "<username>" and password "<password>"
    Then the user should see the message "<message>"

    Examples:
      | username      | password     | message  |
      | standard_user | secret_sauce | Products |
      | problem_user  | secret_sauce | Products |

  @test @regression
  Scenario Outline: failed login attempts show the correct error for <username>

    Given no user is logged in
    And the user is on the login page
    When the user logs in with username "<username>" and password "<password>"
    Then the user should see the message "<message>"

    Examples:
      | username        | password     | message                                                                   |
      | standard_user   |              | Epic sadface: Password is required                                        |
      | standard_user   | wrongpass    | Epic sadface: Username and password do not match any user in this service |
      | fakeuser99      | wrongpass    | Epic sadface: Username and password do not match any user in this service |
      | fakeuser99      | secret_sauce | Epic sadface: Username and password do not match any user in this service |
      | locked_out_user | secret_sauce | Epic sadface: Sorry, this user has been locked out.                       |

  @test @regression
  Scenario Outline: submitting without a username keeps the user on the login page

    Given no user is logged in
    And the user is on the login page
    When the user logs in with username "" and password "<password>"
    Then the login page should still be displayed

    Examples:
      | password     |
      |              |
      | secret_sauce |
