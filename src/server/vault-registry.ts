import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";

import { VaultContext } from "../core/vault-context";
import type {
  RecentVault,
  VaultLinkGraph,
  VaultSnapshot,
} from "../shared/contracts/vault";
import { isValidVaultName } from "../shared/vault-names";

/** One fixed vault (ADR-007) or every child directory of a root (ADR-008). */
export type VaultSource =
  { kind: "root"; root: string } | { kind: "single"; vaultPath: string };

export type VaultRegistryEvents = {
  graphChanged(vault: string, graph: VaultLinkGraph): void;
  vaultChanged(vault: string, snapshot: VaultSnapshot): void;
};

export type VaultRegistryOptions = {
  /** Each vault keeps its review and session state in `<dataDir>/vaults/<name>`. */
  dataDir: string;
  /** Close a vault nobody has used or watched for this long. */
  idleMs?: number;
  indexerBin: string;
};

export class VaultNotFoundError extends Error {
  constructor() {
    super("That vault does not exist.");
  }
}

export class VaultNameError extends Error {}

type OpenEntry = { context: Promise<VaultContext>; lastUsed: number };

const DEFAULT_IDLE_MS = 15 * 60_000;

/**
 * The vaults one `brainarium-server` may serve, opened lazily.
 *
 * A vault's name comes only from the directory listing. A name in a request
 * is looked up there and never joined into a path, so traversal, hidden
 * directories, and symlinks cannot be named into existence.
 */
export class VaultRegistry {
  private readonly open = new Map<string, OpenEntry>();
  private readonly sweepTimer: NodeJS.Timeout;

  constructor(
    private readonly source: VaultSource,
    private readonly options: VaultRegistryOptions,
    private readonly events: VaultRegistryEvents,
    private readonly isInUse: (vault: string) => boolean = () => false,
  ) {
    const idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
    this.sweepTimer = setInterval(
      () => void this.closeIdle(idleMs),
      Math.min(idleMs, 60_000),
    );
    this.sweepTimer.unref();
  }

  get canCreate(): boolean {
    return this.source.kind === "root";
  }

  async list(): Promise<RecentVault[]> {
    const directories = await this.directories();
    const vaults = await Promise.all(
      [...directories].map(async ([name, directory]) => {
        let lastOpenedAt = "";
        try {
          lastOpenedAt = (await stat(directory)).mtime.toISOString();
        } catch {
          // Removed between listing and stat; still listed this once.
        }
        return { id: name, lastOpenedAt, name };
      }),
    );
    return vaults.sort((left, right) => left.name.localeCompare(right.name));
  }

  /** The open context for a listed vault, opening it on first use. */
  context(name: string): Promise<VaultContext> {
    let entry = this.open.get(name);
    if (!entry) {
      const context = this.openContext(name);
      entry = { context, lastUsed: Date.now() };
      this.open.set(name, entry);
      context.catch(() => this.open.delete(name));
    }
    entry.lastUsed = Date.now();
    return entry.context;
  }

  /** Creates an empty vault directory under the root. */
  async create(name: string): Promise<RecentVault> {
    if (this.source.kind !== "root") {
      throw new VaultNameError("This server serves one fixed vault.");
    }
    if (!isValidVaultName(name)) {
      throw new VaultNameError(
        "Use a folder name without slashes that does not start with a dot.",
      );
    }
    if ((await this.directories()).has(name)) {
      throw new VaultNameError("A vault with that name already exists.");
    }
    try {
      await mkdir(path.join(this.source.root, name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new VaultNameError("A vault with that name already exists.");
      }
      throw error;
    }
    return { id: name, lastOpenedAt: new Date().toISOString(), name };
  }

  /** The host path of an open vault, for scrubbing it out of messages. */
  async rootPathOf(name: string): Promise<string | undefined> {
    const entry = this.open.get(name);
    if (!entry) return undefined;
    try {
      return (await entry.context).active?.rootPath;
    } catch {
      return undefined;
    }
  }

  async close(): Promise<void> {
    clearInterval(this.sweepTimer);
    const entries = [...this.open.values()];
    this.open.clear();
    await Promise.all(entries.map((entry) => closeEntry(entry)));
  }

  private async closeIdle(idleMs: number): Promise<void> {
    const cutoff = Date.now() - idleMs;
    for (const [name, entry] of this.open) {
      if (entry.lastUsed > cutoff || this.isInUse(name)) continue;
      this.open.delete(name);
      await closeEntry(entry);
    }
  }

  private async directories(): Promise<Map<string, string>> {
    if (this.source.kind === "single") {
      const { vaultPath } = this.source;
      return new Map([[path.basename(vaultPath), vaultPath]]);
    }
    const directories = new Map<string, string>();
    const entries = await readdir(this.source.root, { withFileTypes: true });
    for (const entry of entries) {
      // `isDirectory` is false for a symlink, so links are never vaults.
      if (entry.isDirectory() && isValidVaultName(entry.name)) {
        directories.set(entry.name, path.join(this.source.root, entry.name));
      }
    }
    return directories;
  }

  private async openContext(name: string): Promise<VaultContext> {
    const directory = (await this.directories()).get(name);
    if (!directory) throw new VaultNotFoundError();
    const dataDir = path.join(this.options.dataDir, "vaults", name);
    await mkdir(dataDir, { recursive: true });
    const context = new VaultContext(
      { dataDir, indexerBin: this.options.indexerBin },
      {
        graphChanged: (graph) => this.events.graphChanged(name, graph),
        vaultChanged: (snapshot) => this.events.vaultChanged(name, snapshot),
      },
    );
    try {
      await context.openVault(directory);
    } catch (error) {
      context.close();
      throw error;
    }
    return context;
  }
}

const closeEntry = async (entry: OpenEntry): Promise<void> => {
  try {
    const context = await entry.context;
    context.close();
    // Background review work queues ahead of this, so state is flushed.
    await context.reviewStates();
  } catch {
    // A vault that failed to open has nothing to close.
  }
};
