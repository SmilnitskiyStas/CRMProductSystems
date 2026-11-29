FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json
USER node
# Process liveness only; queue age and DB outbox monitoring cover stalled work.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD kill -0 1 || exit 1
CMD ["node", "dist/index.js"]
