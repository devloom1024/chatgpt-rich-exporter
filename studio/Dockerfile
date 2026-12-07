# Stage 1: Build shared TS core runtimes, shared UI, and Refolio Studio React frontend
FROM node:22-slim AS frontend-builder
WORKDIR /workspace

COPY package.json package-lock.json ./
COPY packages/core/package.json ./packages/core/
COPY packages/ui/package.json ./packages/ui/
COPY packages/site/package.json ./packages/site/
COPY plugin/package.json ./plugin/
COPY studio/frontend/package.json ./studio/frontend/
RUN npm ci

COPY packages/core ./packages/core
COPY packages/ui ./packages/ui
COPY packages/site ./packages/site
COPY studio/frontend ./studio/frontend
RUN npm run build:runtime && npm run build:studio

# Stage 2: Build self-contained pure-Go Refolio server with embedded Web UI
FROM golang:1.26-bookworm AS go-builder
WORKDIR /workspace/studio

ARG REFOLIO_VERSION=0.8.0

COPY studio/go.mod studio/go.sum ./
RUN go mod download

COPY studio/embed_webui.go studio/embed_webui_stub.go ./
COPY studio/internal ./internal
COPY studio/cmd/server ./cmd/server
COPY --from=frontend-builder /workspace/studio/frontend/dist ./frontend/dist

RUN CGO_ENABLED=0 go build \
    -tags embed_webui \
    -ldflags="-s -w -X github.com/devloom1024/refolio/studio/internal/config.Version=${REFOLIO_VERSION}" \
    -o /out/refolio-server ./cmd/server

# Stage 3: Minimal runtime image
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY --from=go-builder /out/refolio-server /usr/local/bin/refolio-server

ENV REFOLIO_MODE=remote \
    REFOLIO_HOST=0.0.0.0 \
    REFOLIO_PORT=18475 \
    REFOLIO_DATA_DIR=/data

VOLUME ["/data"]
EXPOSE 18475

ENTRYPOINT ["/usr/local/bin/refolio-server"]
