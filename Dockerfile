FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/server/package.json packages/server/tsconfig.json ./packages/server/
COPY packages/frontend/package.json packages/frontend/tsconfig.json packages/frontend/vite.config.ts ./packages/frontend/
COPY packages/mascot/package.json packages/mascot/tsconfig.json packages/mascot/vite.config.ts ./packages/mascot/

RUN pnpm install

COPY packages/shared ./packages/shared
COPY packages/frontend ./packages/frontend
COPY packages/mascot ./packages/mascot
COPY packages/server ./packages/server

RUN pnpm --filter @n8n-fm/shared build && \
    pnpm --filter @n8n-fm/frontend build && \
    pnpm --filter @n8n-fm/mascot build && \
    pnpm --filter @n8n-fm/server build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV PLUGIN_BUNDLE_PATH=/app/packages/frontend/dist/plugin.js
ENV MASCOT_BUNDLE_PATH=/app/packages/mascot/dist/mascot.js

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=builder /app/packages/server/package.json ./packages/server/package.json
COPY --from=builder /app/packages/server/dist ./packages/server/dist
COPY --from=builder /app/packages/server/node_modules ./packages/server/node_modules
COPY --from=builder /app/packages/frontend/dist/plugin.js ./packages/frontend/dist/plugin.js
COPY --from=builder /app/packages/mascot/dist/mascot.js ./packages/mascot/dist/mascot.js

EXPOSE 3000
CMD ["node", "packages/server/dist/index.js"]
