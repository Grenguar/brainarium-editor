# brainarium-mcp over loopback streamable HTTP for a root of vaults (ADR-008).
# Build from the repository root:
#   docker build -f deploy/docker/mcp.Dockerfile -t brainarium-mcp-http .

FROM rust:1.97-bookworm AS build
WORKDIR /src
COPY rust ./rust
COPY brainarium-mcp/Cargo.toml brainarium-mcp/Cargo.lock ./brainarium-mcp/
COPY brainarium-mcp/src ./brainarium-mcp/src
RUN cargo build --release --locked --manifest-path brainarium-mcp/Cargo.toml

FROM debian:bookworm-slim
RUN groupadd --gid 2470 brainarium \
  && useradd --uid 2470 --gid 2470 --no-create-home --shell /usr/sbin/nologin brainarium
COPY --from=build /src/brainarium-mcp/target/release/brainarium-mcp /usr/local/bin/brainarium-mcp
ENV BRAINARIUM_VAULTS_ROOT=/data/vaults \
  BRAINARIUM_MCP_ADDRESS=127.0.0.1:4480
USER 2470:2470
ENTRYPOINT ["/bin/sh", "-c", "mkdir -p \"$BRAINARIUM_VAULTS_ROOT\" && exec brainarium-mcp --http \"$BRAINARIUM_MCP_ADDRESS\""]
