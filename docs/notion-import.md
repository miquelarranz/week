# Notion import

A one-off script moves the Notion "Week" database into Week through the API. Use `--dry-run` first; a re-run adds nothing.

```sh
NOTION_TOKEN=secret_... NOTION_DATABASE_ID=... WEEK_API_URL=http://localhost:3000 WEEK_API_TOKEN=wk_... \
  pnpm --filter @week/notion-import start --dry-run
```

Mapping and caveats in [`packages/notion-import/CLAUDE.md`](../packages/notion-import/CLAUDE.md).
