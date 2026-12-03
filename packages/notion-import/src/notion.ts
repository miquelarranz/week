import type { NotionPage } from "./mapping";

/** A failure with a message that is safe to print. */
export class NotionError extends Error {}

const NOTION_VERSION = "2022-06-28";

export interface NotionOptions {
  token: string | undefined;
  databaseId: string | undefined;
  fetch?: typeof fetch;
}

interface QueryResponse {
  results?: NotionPage[];
  has_more?: boolean;
  next_cursor?: string | null;
  message?: string;
}

/** Every page of a Notion database, following pagination. */
export async function fetchPages(options: NotionOptions): Promise<NotionPage[]> {
  const token = options.token?.trim();
  if (!token) throw new NotionError("NOTION_TOKEN is not set.");
  const databaseId = options.databaseId?.trim();
  if (!databaseId) throw new NotionError("NOTION_DATABASE_ID is not set.");
  const fetchFn = options.fetch ?? fetch;

  const pages: NotionPage[] = [];
  let cursor: string | undefined;
  do {
    let response: Response;
    try {
      response = await fetchFn(
        `https://api.notion.com/v1/databases/${encodeURIComponent(databaseId)}/query`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "notion-version": NOTION_VERSION,
            "content-type": "application/json",
          },
          body: JSON.stringify({ page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
          signal: AbortSignal.timeout(30_000),
        },
      );
    } catch {
      throw new NotionError("Cannot reach the Notion API.");
    }
    const payload = (await response.json().catch(() => undefined)) as QueryResponse | undefined;
    if (response.status === 401) {
      throw new NotionError("Notion rejected the token (invalid or revoked). Check NOTION_TOKEN.");
    }
    if (!response.ok || !payload?.results) {
      throw new NotionError(
        `The Notion API returned ${response.status}: ${payload?.message ?? response.statusText}`,
      );
    }
    pages.push(...payload.results);
    cursor = payload.has_more ? (payload.next_cursor ?? undefined) : undefined;
  } while (cursor);
  return pages;
}
