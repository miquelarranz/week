# Timezone

Each user has an IANA timezone (`users.timezone`, default `Europe/Madrid`): today, the week, the past-day check and the weekly rollover all use it. `GET /me` returns the settings and `PATCH /me` changes the zone (`{"timezone": "America/New_York"}`, 400 for an invalid one). The same call takes the account `theme` (`original` by default; `paper`, `linen`, `slate`, `dune`, `fjord`, `bloom`): send `timezone`, `theme` or both, 400 for an empty body or an unknown value. Light/dark stays a per-device choice; the web app has a Settings view with a selector.
