# Timezone

Each user has an IANA timezone (`users.timezone`, default `Europe/Madrid`): today, the week, the past-day check and the weekly rollover all use it. `GET /me` returns the settings and `PATCH /me` changes the zone (`{"timezone": "America/New_York"}`, 400 for an invalid one); the web app has a Settings view with a selector.
