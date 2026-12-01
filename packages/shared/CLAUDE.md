# @week/shared

Zod schemas and the API types inferred from them. Used by the API, web and MCP packages.

## Rules

- Schema first: define it in Zod, export the inferred type, never hand-write a duplicate type.
- No runtime dependencies besides `zod`. No I/O.

## Test

`pnpm --filter @week/shared test` (Vitest). Test that valid input parses and invalid input is rejected.
