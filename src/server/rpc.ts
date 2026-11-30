import type { VaultContext } from "../core/vault-context";
import type { WebRpcMethod } from "../shared/contracts/web";
import type {
  BrainariumAppInfo,
  RestoredVaultSession,
  VaultSnapshot,
} from "../shared/contracts/vault";

declare const BRAINARIUM_VERSION: string | undefined;

/**
 * The web client never learns where the vault lives on the host. The
 * renderer uses `rootPath` only to tell one vault from another, so the
 * vault's listed name serves it equally well.
 */
export const webSnapshot = (
  snapshot: VaultSnapshot,
  vault: string,
): VaultSnapshot => ({ ...snapshot, rootPath: `vault:${vault}` });

export const webAppInfo = (canCreateVault: boolean): BrainariumAppInfo => ({
  capabilities: {
    chooseVault: false,
    cloudSync: false,
    copyPath: false,
    createVault: canCreateVault,
    exportPdf: false,
    importImage: false,
    recentVaults: true,
    trash: false,
  },
  description: "A local-first editor for the files you already trust.",
  name: "Brainarium",
  version: typeof BRAINARIUM_VERSION === "string" ? BRAINARIUM_VERSION : "",
});

const activeSnapshot = (vaults: VaultContext): VaultSnapshot => {
  const snapshot = vaults.active;
  if (!snapshot) throw new Error("The vault is not open yet.");
  return snapshot;
};

type Handler = (
  vaults: VaultContext,
  args: unknown[],
  vault: string,
) => Promise<unknown>;

/**
 * Every method the web client may call, each validated by `VaultContext`
 * exactly as the desktop IPC handlers are. Host-integrated methods are absent
 * on purpose: the server reports them as unavailable and answers 501.
 */
export const RPC_HANDLERS: Record<WebRpcMethod, Handler> = {
  buildVaultLinkGraph: (vaults) => vaults.linkGraph(),
  changeReview: (vaults, [relativePath]) => vaults.changeReview(relativePath),
  markAllReviewed: (vaults) => vaults.markAllReviewed(),
  markReviewed: (vaults, [relativePath]) => vaults.markReviewed(relativePath),
  readDocument: (vaults, [relativePath]) => vaults.readDocument(relativePath),
  readLocalImage: (vaults, [request]) => vaults.readLocalImage(request),
  restoreVaultSession: async (
    vaults,
    _args,
    vault,
  ): Promise<RestoredVaultSession> => {
    const snapshot = activeSnapshot(vaults);
    return {
      ...(await vaults.restoredState(snapshot)),
      snapshot: webSnapshot(snapshot, vault),
    };
  },
  reviewStates: (vaults) => vaults.reviewStates(),
  saveDocument: (vaults, [input]) => vaults.saveDocument(input),
  saveVaultSession: (vaults, [session]) => vaults.saveSession(session),
  searchVault: (vaults, [query]) => vaults.search(query),
};
