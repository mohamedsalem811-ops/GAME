# Build from the repository root:  docker build -f services/api/Dockerfile -t wasly-api .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY services/api/package.json services/api/
RUN pnpm install --frozen-lockfile --filter @wasly/api...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY services/api services/api
RUN pnpm --filter @wasly/shared build && pnpm --filter @wasly/api build \
 && pnpm deploy --filter @wasly/api --prod --legacy /out

FROM node:22-alpine
ENV NODE_ENV=production
# Converts voice notes from phones and browsers into one format every device plays.
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./
COPY --from=build /repo/services/api/dist ./dist
COPY --from=build /repo/services/api/drizzle ./drizzle
# The photo folder belongs to the app user, so a new volume mounted here does too.
RUN mkdir -p /data/files && chown node:node /data/files
USER node
# The commit, so /api/health can say which build is live. Set last: it changes every build.
ARG GIT_SHA=dev
ENV GIT_SHA=$GIT_SHA
EXPOSE 4000
CMD ["node", "dist/main.js"]
