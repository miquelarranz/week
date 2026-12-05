# Pull request previews

Each pull request gets a clickable UI preview on Netlify, posted as one comment (`.github/workflows/preview.yml`, alias `pr-<number>`). It is the web app built with `VITE_MOCK_API=true`: seeded sample tasks held in memory, simulated sign-in, no backend or database. Changes live in the browser tab only; a reload resets them. The workflow is separate from CI and not a required check.

One-time setup: create a Netlify site (no build settings needed, deploys come from CI), then add the GitHub secrets `NETLIFY_AUTH_TOKEN` (a personal access token) and `NETLIFY_SITE_ID`. Without them, and on Dependabot PRs, the workflow skips cleanly. Preview URLs are public, so the seed data is harmless samples.

Run the mock mode locally: `VITE_MOCK_API=true pnpm --filter @week/web dev`. Every new endpoint needs a mock handler (see [`apps/web/CLAUDE.md`](../apps/web/CLAUDE.md)).
