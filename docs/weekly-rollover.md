# Weekly rollover

Per user: on the user's first request of a new week (in their timezone), tasks planned in earlier weeks that are not done go back to the backlog, and the web app shows "N tasks moved to backlog" until you dismiss it. It runs lazily inside the API (no scheduler), once per week, in one transaction. See [`docs/decisions/0004-lazy-rollover.md`](decisions/0004-lazy-rollover.md).
