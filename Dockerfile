# One image: the API process also serves the built web app. Plain Docker, nothing host-specific:
# configuration comes from environment variables.
FROM node:26-slim AS base
ENV PNPM_HOME=/pnpm
# Node 25+ no longer bundles corepack, so install pnpm directly.
RUN npm install -g pnpm@9.15.9
WORKDIR /app

# Build the web app. VITE_MOCK_API is deliberately unset: no mock code in the bundle.
FROM base AS web-build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @week/web... --ignore-scripts
COPY tsconfig.base.json ./
COPY apps/web apps/web
COPY packages/core packages/core
COPY packages/shared packages/shared
RUN pnpm --filter @week/web build

FROM base
ENV NODE_ENV=production \
    WEB_DIST=/app/apps/web/dist
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/core/package.json packages/core/
COPY packages/mcp/package.json packages/mcp/
COPY packages/shared/package.json packages/shared/
# Dev dependencies are needed too: the workspace packages are TypeScript run by tsx.
RUN pnpm install --frozen-lockfile --filter @week/api... --prod=false --ignore-scripts

COPY tsconfig.base.json ./
COPY apps/api apps/api
COPY packages/core packages/core
COPY packages/mcp packages/mcp
COPY packages/shared packages/shared
COPY --from=web-build /app/apps/web/dist apps/web/dist

USER node
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node_modules/.bin/tsx", "src/server.ts"]
