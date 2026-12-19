# Repository layout

- `apps/web`: React PWA.
- `apps/api`: Hono API on Postgres.
- `apps/desktop`: Electron tray capture app (see [desktop app](desktop-app.md)).
- `packages/core`: pure domain logic.
- `packages/shared`: Zod schemas and API types.
- `packages/mcp`: MCP server (see [MCP server](mcp-server.md)).
- `packages/notion-import`: one-off Notion import script (see [Notion import](notion-import.md)).

For how the modules depend on each other, see [architecture](architecture.md).
