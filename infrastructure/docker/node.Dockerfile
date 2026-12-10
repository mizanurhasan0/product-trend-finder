# syntax=docker/dockerfile:1
# Targets: api | worker | web.  Build context: repository root.
FROM node:24-alpine AS base
RUN npm install -g pnpm@12.23.0 && apk add --no-cache libc6-compat
WORKDIR /repo

FROM base AS build
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@gpi/api --filter=@gpi/data-worker --filter=@gpi/web

# ---- api (also runs migrations) ----
FROM build AS api-deploy
RUN pnpm --filter @gpi/api deploy --prod /out/api && cp -r apps/api/dist /out/api/dist

FROM node:24-alpine AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-deploy /out/api ./
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]

# ---- worker ----
FROM build AS worker-deploy
RUN pnpm --filter @gpi/data-worker deploy --prod /out/worker && cp -r apps/data-worker/dist /out/worker/dist

FROM node:24-alpine AS worker
ENV NODE_ENV=production
WORKDIR /app
COPY --from=worker-deploy /out/worker ./
USER node
CMD ["node", "dist/main.js"]

# ---- web (Next.js standalone) ----
FROM node:24-alpine AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
