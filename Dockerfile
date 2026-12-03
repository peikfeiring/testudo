FROM node:24-slim AS base
RUN corepack enable
WORKDIR /app

FROM base AS web
COPY . .
RUN pnpm install --frozen-lockfile --filter @testudo/web...
RUN pnpm --filter @testudo/web build

# The backend runs its TypeScript directly, and Node refuses to do that for files
# inside node_modules. So the image keeps the workspace layout, where the shared
# packages are symlinked from packages/, instead of a flattened pnpm deploy.
FROM base
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/parsers packages/parsers
COPY packages/protocol packages/protocol
COPY apps/backend apps/backend
RUN pnpm install --frozen-lockfile --prod --filter @testudo/backend...
COPY --from=web /app/apps/web/dist apps/web/dist
ENV WEB_DIST=/app/apps/web/dist
WORKDIR /app/apps/backend
USER node
CMD ["node", "src/main.ts"]
