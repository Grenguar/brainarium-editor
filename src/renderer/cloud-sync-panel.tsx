import { useEffect, useState } from "react";

import type { CloudSyncStatus } from "../shared/contracts/cloud-sync";
import type { RecentVault } from "../shared/contracts/vault";
import { isValidVaultName } from "../shared/vault-names";
import { api } from "./api";

const ORIGIN_KEY = "brainarium.cloud.origin";

const rememberedOrigin = (): string => {
  try {
    return window.localStorage.getItem(ORIGIN_KEY) ?? "";
  } catch {
    return "";
  }
};

const rememberOrigin = (origin: string): void => {
  try {
    window.localStorage.setItem(ORIGIN_KEY, origin);
  } catch {
    // Storage may be unavailable; the field simply starts empty next time.
  }
};

const describe = (status: Extract<CloudSyncStatus, { linked: true }>) => {
  if (status.state === "syncing") return "Syncing…";
  if (status.state === "offline") return "Offline — changes wait here";
  if (status.state === "error") return status.message ?? "Sync failed";
  const when = status.lastSyncedAt
    ? new Date(status.lastSyncedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : undefined;
  return when ? `Synced at ${when}` : "Linked";
};

/**
 * Links the open folder to a cloud vault and shows how its sync is doing
 * (ADR-008). Unlinked, it offers to pick or create a cloud vault on a
 * Brainarium server reachable over the tailnet.
 */
export const CloudSyncPanel = ({
  folderName,
  vaultKey,
}: {
  folderName: string;
  /** Changes when another vault opens, so the status is fetched again. */
  vaultKey: string;
}): React.JSX.Element => {
  const [status, setStatus] = useState<CloudSyncStatus>({ linked: false });
  const [isOpen, setIsOpen] = useState(false);
  const [origin, setOrigin] = useState(rememberedOrigin);
  const [vaults, setVaults] = useState<RecentVault[] | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;
    setIsOpen(false);
    setVaults(undefined);
    void api.cloudSyncStatus().then((current) => {
      if (!cancelled) setStatus(current);
    });
    const unsubscribe = api.onCloudSyncStatus(setStatus);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [vaultKey]);

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message.replace(
              /^Error invoking remote method '[^']+': /,
              "",
            )
          : "That did not work.",
      );
    } finally {
      setBusy(false);
    }
  };

  const findVaults = () =>
    run(async () => {
      setVaults(await api.listCloudVaults(origin));
      rememberOrigin(origin);
    });

  const link = (vault: string, create: boolean) =>
    run(async () => {
      setStatus(await api.linkCloudVault({ create, origin, vault }));
      setIsOpen(false);
    });

  if (status.linked) {
    return (
      <section className="cloud-sync" aria-label="Cloud sync">
        <p className="cloud-sync-label">CLOUD · {status.vault}</p>
        <p className="cloud-sync-state" role="status">
          {describe(status)}
          {status.conflicts > 0 &&
            ` · ${status.conflicts} conflict ${status.conflicts === 1 ? "copy" : "copies"}`}
        </p>
        <div className="cloud-sync-actions">
          <button
            disabled={busy || status.state === "syncing"}
            type="button"
            onClick={() =>
              void run(async () => setStatus(await api.syncCloudVaultNow()))
            }
          >
            Sync now
          </button>
          <button
            disabled={busy}
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  "Stop syncing this folder? Files stay on this Mac and in the cloud.",
                )
              ) {
                void run(async () => setStatus(await api.unlinkCloudVault()));
              }
            }}
          >
            Stop syncing
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </section>
    );
  }

  const suggested = isValidVaultName(folderName) ? folderName : undefined;
  return (
    <section className="cloud-sync" aria-label="Cloud sync">
      {!isOpen ? (
        <button
          className="cloud-sync-open"
          type="button"
          onClick={() => setIsOpen(true)}
        >
          Sync with cloud…
        </button>
      ) : (
        <form
          className="cloud-sync-form"
          onSubmit={(event) => {
            event.preventDefault();
            void findVaults();
          }}
        >
          <label>
            <span className="cloud-sync-label">SERVER</span>
            <input
              autoComplete="url"
              placeholder="https://brainarium.your-tailnet.ts.net"
              spellCheck={false}
              type="url"
              value={origin}
              onChange={(event) => setOrigin(event.target.value)}
            />
          </label>
          <div className="cloud-sync-actions">
            <button disabled={busy || !origin} type="submit">
              {busy && !vaults ? "Connecting…" : "Find vaults"}
            </button>
            <button type="button" onClick={() => setIsOpen(false)}>
              Cancel
            </button>
          </div>
          {vaults && (
            <div className="cloud-sync-vaults">
              {vaults.map((vault) => (
                <button
                  disabled={busy}
                  key={vault.id}
                  type="button"
                  onClick={() => void link(vault.id, false)}
                >
                  Link to {vault.name}
                </button>
              ))}
              {suggested && !vaults.some((vault) => vault.id === suggested) && (
                <button
                  disabled={busy}
                  type="button"
                  onClick={() => void link(suggested, true)}
                >
                  Create “{suggested}” in the cloud
                </button>
              )}
            </div>
          )}
          {error && <p className="error">{error}</p>}
        </form>
      )}
    </section>
  );
};
