import path from "node:path";

import type { VaultSource } from "./vault-registry";

/**
 * Configuration for one `brainarium-server` process (ADR-007, ADR-008). It
 * is read once from the environment, mirroring `brainarium-mcp`: a client
 * can pick only among the vaults this names, and never the listener or who
 * may connect.
 */
export type ServerConfig = {
  /** Logins the private-network proxy may vouch for, compared exactly. */
  allowedLogins: ReadonlySet<string>;
  /** Review and session state, kept outside the vault. */
  dataDir: string;
  indexerBin: string;
  port: number;
  /** The browser-facing origin, such as `https://host.tailnet.ts.net`. */
  publicOrigin: string;
  /** `BRAINARIUM_VAULT` (one vault) or `BRAINARIUM_VAULTS_ROOT` (every child). */
  vaults: VaultSource;
  /** The built web client (`dist/web`). */
  webRoot: string;
};

/** The only address the server ever listens on. */
export const SERVER_HOST = "127.0.0.1";

export class ServerConfigError extends Error {}

const required = (environment: NodeJS.ProcessEnv, name: string): string => {
  const value = environment[name]?.trim();
  if (!value) throw new ServerConfigError(`${name} is required.`);
  return value;
};

export const readServerConfig = (
  environment: NodeJS.ProcessEnv,
  defaults: { indexerBin: string; webRoot: string },
): ServerConfig => {
  const single = environment.BRAINARIUM_VAULT?.trim();
  const root = environment.BRAINARIUM_VAULTS_ROOT?.trim();
  if (Boolean(single) === Boolean(root)) {
    throw new ServerConfigError(
      "Set exactly one of BRAINARIUM_VAULT and BRAINARIUM_VAULTS_ROOT.",
    );
  }
  const vaults: VaultSource = single
    ? { kind: "single", vaultPath: path.resolve(single) }
    : { kind: "root", root: path.resolve(root ?? "") };
  const servedPath = vaults.kind === "single" ? vaults.vaultPath : vaults.root;
  const dataDir = path.resolve(required(environment, "BRAINARIUM_SERVER_DATA"));
  if (
    dataDir === servedPath ||
    dataDir.startsWith(`${servedPath}${path.sep}`)
  ) {
    throw new ServerConfigError(
      "BRAINARIUM_SERVER_DATA must be outside the served vaults.",
    );
  }

  const allowedLogins = new Set(
    required(environment, "BRAINARIUM_ALLOWED_LOGINS")
      .split(",")
      .map((login) => login.trim())
      .filter(Boolean),
  );
  if (allowedLogins.size === 0) {
    throw new ServerConfigError(
      "BRAINARIUM_ALLOWED_LOGINS must name at least one login.",
    );
  }

  let publicOrigin: string;
  try {
    const url = new URL(required(environment, "BRAINARIUM_PUBLIC_ORIGIN"));
    if (url.protocol !== "https:" && url.hostname !== "localhost") {
      throw new ServerConfigError(
        "BRAINARIUM_PUBLIC_ORIGIN must use https (or be localhost).",
      );
    }
    publicOrigin = url.origin;
  } catch (error) {
    if (error instanceof ServerConfigError) throw error;
    throw new ServerConfigError("BRAINARIUM_PUBLIC_ORIGIN must be a URL.");
  }

  const port = Number(environment.BRAINARIUM_SERVER_PORT ?? "4477");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ServerConfigError("BRAINARIUM_SERVER_PORT must be a TCP port.");
  }

  return {
    allowedLogins,
    dataDir,
    indexerBin: environment.BRAINARIUM_INDEXER_BIN ?? defaults.indexerBin,
    port,
    publicOrigin,
    vaults,
    webRoot: environment.BRAINARIUM_WEB_ROOT ?? defaults.webRoot,
  };
};
