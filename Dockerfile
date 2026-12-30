# npm runs on the building machine's own platform: Node crashes when ARM is emulated.
# The packages the hub loads are plain JavaScript, so they work on every platform.
FROM --platform=$BUILDPLATFORM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend-build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY frontend ./frontend
COPY locales ./locales
COPY lib/permissions.js lib/permissions.d.ts lib/notification-text.js lib/notification-text.d.ts lib/notification-catalog.js lib/notification-catalog.d.ts ./lib/
COPY lib/cost-forecast.js lib/cost-forecast.d.ts lib/statement-text.js lib/statement-text.d.ts ./lib/
COPY lib/virtual-printer.js lib/markdown.js lib/markdown.d.ts ./lib/
COPY scripts/licenses.js scripts/build-app.js ./scripts/
COPY tsconfig.json ./
# 1 adds the tools for development to the browser app (docs/development.md).
ARG HUB_DEV_TOOLS=
RUN HUB_DEV_TOOLS=$HUB_DEV_TOOLS npm run build:frontend

FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    CONFIG_PATH=/app/config.docker.json \
    DATA_DIR=/data

# FFmpeg turns timelapse frames into MP4s (and grabs frames from video streams).
RUN apk add --no-cache ffmpeg

COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
COPY --from=frontend-build /app/public/build ./public/build
RUN mkdir -p /data && chown node:node /data

USER node
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1

CMD ["node", "server.js"]
