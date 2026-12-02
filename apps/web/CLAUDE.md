# @week/web

React + Vite PWA: Tailwind v4, shadcn/ui components, TanStack Query, `vite-plugin-pwa`.

## Rules

- Mobile-first; the week view shows all seven days without horizontal scroll.
- Types and schemas come from `@week/shared`; do not redefine API types.
- File names are kebab-case (`task-row.tsx` exports `TaskRow`); Biome fails lint otherwise.
- Style: minimalist, light and dark themes, palette from miquelarranz.com.

## Design tokens

Defined once in `src/index.css` as CSS variables (`:root` light, `.dark` dark) and mapped to Tailwind names with `@theme inline`. Use the semantic classes (`bg-background`, `bg-surface`, `text-foreground`, `text-muted`, `border-border`, `text-accent`, `text-danger`), never raw hex values.

- Accent: `#3b6ef7` light, `#6b8fff` dark. Background: `#f4f6f8` / `#0f1117`.
- Headings use the serif font (Newsreader, `font-serif`, applied to `h1`-`h3`); small labels use `font-mono`.
- Quadrant colours added later must stay muted on top of this palette.

## Theme

`src/theme/theme.ts` holds the logic: a stored choice (`localStorage` key `week-theme`) wins, otherwise the system theme. The `dark` class on `<html>` switches the tokens. The inline script in `index.html` applies it before first paint; keep it in sync with `theme.ts`.

## Components

shadcn/ui style: components live in `src/components/ui` (add more with the shadcn CLI, config in `components.json`), use `cn()` from `src/lib/utils.ts` and the `@/` alias for `src/`. Feature components live in `src/components`.

## API access

`src/lib/api.ts` (`API_URL`, `VITE_API_URL`, default `/api`). Every screen that depends on the API must show a clear message when it is unreachable (see `ApiStatus`). The service worker never caches `/api`.

## Test

- `pnpm --filter @week/web test`: Vitest with Testing Library (jsdom).
- `pnpm --filter @week/web e2e`: Playwright against `vite build` + `vite preview` (Pixel 7 profile). CI installs Chromium and runs it.
- Biome parses Tailwind directives (`css.parser.tailwindDirectives` in `biome.json`).
