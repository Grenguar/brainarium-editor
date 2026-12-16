import path from "node:path";

import { readServerConfig, SERVER_HOST, ServerConfigError } from "./config";
import { startBrainariumServer } from "./server";

/**
 * `brainarium-server` entry point. The bundle lives in `dist/server/`, beside
 * `dist/web/`; the indexer defaults to the repository's release build.
 */
async function main(): Promise<void> {
  const bundleDirectory = __dirname;
  let config;
  try {
    config = readServerConfig(process.env, {
      indexerBin: path.resolve(
        bundleDirectory,
        "..",
        "..",
        "rust",
        "target",
        "release",
        "brainarium-indexer",
      ),
      webRoot: path.resolve(bundleDirectory, "..", "web"),
    });
  } catch (error) {
    if (error instanceof ServerConfigError) {
      process.stderr.write(`brainarium-server: ${error.message}\n`);
      process.exit(2);
    }
    throw error;
  }

  const server = await startBrainariumServer(config);
  process.stderr.write(
    `brainarium-server: serving ${config.vaults.kind === "single" ? "one vault" : "a vaults root"} on http://${SERVER_HOST}:${server.port} for ${config.publicOrigin}\n`,
  );

  const shutdown = (): void => {
    void server.close().then(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `brainarium-server: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});
