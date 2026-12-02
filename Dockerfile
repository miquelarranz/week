# API image. Plain Docker, nothing host-specific: configuration comes from environment variables.
FROM node:22-slim
ENV NODE_ENV=production \
    PNPM_HOME=/pnpm
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/core/package.json packages/core/
COPY packages/shared/package.json packages/shared/
# Dev dependencies are needed too: the workspace packages are TypeScript run by tsx.
RUN pnpm install --frozen-lockfile --filter @week/api... --prod=false --ignore-scripts

COPY tsconfig.base.json ./
COPY apps/api apps/api
COPY packages/core packages/core
COPY packages/shared packages/shared

USER node
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node_modules/.bin/tsx", "src/server.ts"]
