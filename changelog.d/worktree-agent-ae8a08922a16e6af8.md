### Removed

- Remove OpenBot credits from the account service: credit purchases, balances, welcome credits, the
  free monthly credits of a license, credit codes, server credit moves and the credits activity. The
  `/v1/me/credits` routes and the OpenBot media routes (`/v1/media/*`) now answer 404.
- Remove the Credits page and the OpenBot Credits section of the terms from openbot.run.
