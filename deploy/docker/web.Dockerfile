# brainarium-server and the web client for a root of vaults (ADR-008).
# Build from the repository root:
#   docker build -f deploy/docker/web.Dockerfile -t brainarium-web .

FROM rust:1.97-bookworm AS indexer
WORKDIR /src
COPY rust ./rust
RUN cargo build --release --locked --manifest-path rust/Cargo.toml

FROM node:24-bookworm-slim AS bundle
WORKDIR /src
# The web build needs webpack, not Electron's ~100 MB binary.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm run build:web && pnpm run build:server

FROM node:24-bookworm-slim
RUN groupadd --gid 2470 brainarium \
  && useradd --uid 2470 --gid 2470 --no-create-home --shell /usr/sbin/nologin brainarium
COPY --from=bundle /src/dist/web /app/dist/web
COPY --from=bundle /src/dist/server /app/dist/server
COPY --from=indexer /src/rust/target/release/brainarium-indexer /app/bin/brainarium-indexer
COPY deploy/docker/web-entrypoint.sh /app/entrypoint.sh
ENV NODE_ENV=production \
  BRAINARIUM_INDEXER_BIN=/app/bin/brainarium-indexer \
  BRAINARIUM_WEB_ROOT=/app/dist/web \
  BRAINARIUM_VAULTS_ROOT=/data/vaults \
  BRAINARIUM_SERVER_DATA=/data/state/server \
  BRAINARIUM_SERVER_PORT=4477
USER 2470:2470
ENTRYPOINT ["/app/entrypoint.sh"]
