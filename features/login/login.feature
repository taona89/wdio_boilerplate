Feature: Login

  @test @smoke @regression
  Scenario Outline: log into Swag Labs as <username>

    Given no user is logged in
    And the user is on the login page
    When the user logs in with username "<username>" and password "<password>"
    Then the user should see the message "<message>"
    And the page should match the screenshot baseline "<screenshot>"

    Examples:
      | username      | password     | message  | screenshot                  |
      | standard_user | secret_sauce | Products | login-success-standard-user |
      | problem_user  | secret_sauce | Products | login-success-problem-user  |

  @test @regression
  Scenario Outline: failed login as "<username>" with password "<password>" shows the correct error

    Given no user is logged in
    And the user is on the login page
    When the user logs in with username "<username>" and password "<password>"
    Then the user should see the message "<message>"
    And the page should match the screenshot baseline "<screenshot>"

    Examples:
      | username        | password     | message                                                                   | screenshot                              |
      | standard_user   |              | Epic sadface: Password is required                                        | login-error-password-required           |
      | standard_user   | wrongpass    | Epic sadface: Username and password do not match any user in this service | login-error-wrong-password              |
      | fakeuser99      | wrongpass    | Epic sadface: Username and password do not match any user in this service | login-error-unknown-user-wrong-password |
      | fakeuser99      | secret_sauce | Epic sadface: Username and password do not match any user in this service | login-error-unknown-user                |
      | locked_out_user | secret_sauce | Epic sadface: Sorry, this user has been locked out.                       | login-error-locked-out                  |

  @test @regression
  Scenario Outline: submitting with no username and password "<password>" keeps the user on the login page

    Given no user is logged in
    And the user is on the login page
    When the user logs in with username "" and password "<password>"
    Then the login page should still be displayed
    And the page should match the screenshot baseline "<screenshot>"

    Examples:
      | password     | screenshot                    |
      |              | login-error-empty-form        |
      | secret_sauce | login-error-username-required |
