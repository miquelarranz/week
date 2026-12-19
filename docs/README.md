# Documentation

Short pages, one topic each. The [project README](../README.md) has the overview and the quick start.

## Concepts

- [Architecture](architecture.md): modules, API layering, data model.
- [Repository layout](layout.md): what each app and package is.
- [Timezone](timezone.md): per-user timezone, default `Europe/Madrid`.
- [Weekly rollover](weekly-rollover.md): unfinished tasks go back to the backlog each week.
- [Archive](archive.md): old done tasks leave the lists but are kept.
- [Decisions](decisions/README.md): one ADR per technical choice (Fly.io, Hono, Drizzle, real dates, tokens, OAuth, rate limits, the project template, backups, and more).

## Using the apps

- [Web app](web-app.md): views, routes, phone navigation.
- [Offline capture](offline-capture.md) and [voice input](voice-input.md).
- [Capture shortcut on the Pixel](pixel-capture-shortcut.md) and [Android widget voice capture](android-widget-voice-capture.md).
- [Desktop capture app](desktop-app.md): install and update on Linux.
- [Pull request previews](pr-previews.md): the mock mode used for previews and screenshots.

## API and integrations

- [API](api.md) and [authentication](authentication.md).
- [MCP server](mcp-server.md) and [connect Claude remotely](connect-claude-remote-mcp.md).
- [Notion import](notion-import.md).

## Running it

- [Local development](local-development.md): setup, environment variables, checks, commands.
- [Deploy](deploy.md): Fly.io runbook, secrets, DNS, rollback.
- [Database backups](database-backups.md): what is backed up, restore drill.
- [Backups (template page)](backups.md): pointer to the page above.
- [Adding a tester](adding-a-tester.md).
- [Secret scanning](secret-scanning.md).
- [Dependency updates](dependency-updates.md): Dependabot routine and auto-merge.
- Week is kept up to date with project-template: see the [README](../README.md#template).
