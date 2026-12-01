# @week/web

React + Vite PWA (TanStack Query, Tailwind). Currently a placeholder; MIQ-23 adds the shell.

## Rules

- Mobile-first; the week view shows all seven days without horizontal scroll.
- Types and schemas come from `@week/shared`; do not redefine API types.
- Style: minimalist, light and dark themes, palette from the design note.

## Test

`pnpm --filter @week/web test` (Vitest). Playwright e2e arrives with the capture flows.
