#!/bin/sh
# The vaults root and server state live on the shared /data volume; the first
# task on a fresh bucket creates them.
set -eu
mkdir -p "$BRAINARIUM_VAULTS_ROOT" "$BRAINARIUM_SERVER_DATA"
exec node /app/dist/server/main.js
