/** Answers `GET /spaces` itself so the tests of other tools need not mock it. */
export const withSpaces = (inner: typeof fetch): typeof fetch =>
  (async (url: string | URL | Request, init?: RequestInit) =>
    String(url).endsWith("/spaces")
      ? new Response(
          JSON.stringify({
            spaces: [
              {
                id: "01900000-0000-7000-8000-0000000000e1",
                name: "Personal",
                emoji: null,
                accent: null,
                position: 0,
                archivedAt: null,
                createdAt: "2026-12-01T10:00:00.000Z",
              },
            ],
          }),
          { headers: { "content-type": "application/json" } },
        )
      : inner(url as string, init)) as typeof fetch;
