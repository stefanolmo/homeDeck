# Stage 1: Build frontend + server bundle
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# Stage 2: Minimal production runtime
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data

# Create non-root app user and persistent data directory
RUN addgroup -g 1000 homedeck && adduser -u 1000 -G homedeck -D -H homedeck \
  && mkdir -p /data/uploads \
  && chown -R homedeck:homedeck /data /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder --chown=homedeck:homedeck /app/dist ./dist
COPY --from=builder --chown=homedeck:homedeck /app/dist-server ./dist-server

USER homedeck
EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "dist-server/server.mjs"]
