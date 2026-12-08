# Build from the repository root:  docker build -f apps/track/Dockerfile -t wasly-track .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/track/package.json apps/track/
RUN pnpm install --frozen-lockfile --filter @wasly/track...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/track apps/track
RUN pnpm --filter @wasly/shared build && pnpm --filter @wasly/track build

FROM node:22-alpine
ENV NODE_ENV=production PORT=3001 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build /repo/apps/track/.next/standalone ./
COPY --from=build /repo/apps/track/.next/static ./apps/track/.next/static
COPY --from=build /repo/apps/track/public ./apps/track/public
USER node
EXPOSE 3001
CMD ["node", "apps/track/server.js"]
