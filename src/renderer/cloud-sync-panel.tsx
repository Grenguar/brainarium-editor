import { useEffect, useId, useRef, useState } from "react";

import {
  cloudOrigin,
  type CloudSyncStatus,
} from "../shared/contracts/cloud-sync";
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
  // Linking returns at once and the first pass runs in the background; it
  // can take a while, and Stop syncing ends it.
  if (status.state === "syncing") {
    return status.lastSyncedAt ? "Syncing…" : "First sync in progress…";
  }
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

/** Why a server address cannot be used yet, or undefined when it can. */
export const serverAddressProblem = (value: string): string | undefined => {
  if (!value.trim()) return "Enter your Brainarium server address.";
  return cloudOrigin(value)
    ? undefined
    : "Use the full https:// address of your Brainarium server.";
};

/** Why a new cloud vault name cannot be used, or undefined when it can. */
export const newVaultNameProblem = (
  name: string,
  vaults: readonly RecentVault[],
): string | undefined => {
  if (!name) return "Name the new cloud vault.";
  if (!isValidVaultName(name)) {
    return "Use one name without slashes, leading dots, or surrounding spaces.";
  }
  if (vaults.some((vault) => vault.id === name)) {
    return "A cloud vault with that name exists; link to it above.";
  }
  return undefined;
};

/**
 * The server's vaults after "Find vaults": one button per vault, an explicit
 * empty state, and always a way to create one, named after this folder when
 * that name works and is free, otherwise from a small validated field.
 */
export const CloudVaultChoices = ({
  busy,
  folderName,
  onLink,
  vaults,
}: {
  busy: boolean;
  folderName: string;
  onLink: (vault: string, create: boolean) => void;
  vaults: readonly RecentVault[];
}): React.JSX.Element => {
  const fieldId = useId();
  const suggested =
    newVaultNameProblem(folderName, vaults) === undefined
      ? folderName
      : undefined;
  const [name, setName] = useState("");
  const problem = newVaultNameProblem(name, vaults);
  return (
    <div className="cloud-sync-vaults">
      {vaults.length === 0 ? (
        <p className="cloud-sync-empty" role="status">
          No vaults on this server yet.
        </p>
      ) : (
        <>
          <p className="cloud-sync-hint" role="status">
            {vaults.length === 1
              ? "1 vault on this server."
              : `${vaults.length} vaults on this server.`}
          </p>
          {vaults.map((vault) => (
            <button
              disabled={busy}
              key={vault.id}
              type="button"
              onClick={() => onLink(vault.id, false)}
            >
              Link to {vault.name}
            </button>
          ))}
        </>
      )}
      {suggested ? (
        <button
          className="cloud-sync-create"
          disabled={busy}
          type="button"
          onClick={() => onLink(suggested, true)}
        >
          Create “{suggested}” in the cloud
        </button>
      ) : (
        <div className="cloud-sync-new">
          <label htmlFor={fieldId}>New cloud vault name</label>
          <input
            aria-describedby={
              name && problem ? `${fieldId}-problem` : undefined
            }
            aria-invalid={name !== "" && problem !== undefined}
            autoCapitalize="none"
            autoCorrect="off"
            id={fieldId}
            spellCheck={false}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          {name && problem && (
            <p className="cloud-sync-hint" id={`${fieldId}-problem`}>
              {problem}
            </p>
          )}
          <button
            className="cloud-sync-create"
            disabled={busy || problem !== undefined}
            type="button"
            onClick={() => onLink(name, true)}
          >
            Create in the cloud
          </button>
        </div>
      )}
    </div>
  );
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
  const panelRef = useRef<HTMLElement>(null);
  const serverFieldRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();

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

  // The panel sits at the bottom of the sidebar; bring the whole form into
  // view when it opens or grows, rather than leaving it clipped.
  useEffect(() => {
    if (!isOpen) return;
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.scrollIntoView({ block: "nearest" });
      if (vaults === undefined) serverFieldRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, vaults, error]);

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message.replace(
              /^Error invoking remote method '[^']+': (?:Error: )?/,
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
      setVaults(undefined);
      const address = cloudOrigin(origin) ?? origin;
      setVaults(await api.listCloudVaults(address));
      rememberOrigin(address);
    });

  const link = (vault: string, create: boolean) =>
    run(async () => {
      setStatus(
        await api.linkCloudVault({
          create,
          origin: cloudOrigin(origin) ?? origin,
          vault,
        }),
      );
      setIsOpen(false);
    });

  if (status.linked) {
    return (
      <section className="cloud-sync" aria-label="Cloud sync">
        <p className="cloud-sync-label">Cloud · {status.vault}</p>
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
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    );
  }

  const addressProblem = serverAddressProblem(origin);
  return (
    <section className="cloud-sync" aria-label="Cloud sync" ref={panelRef}>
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
            if (!addressProblem) void findVaults();
          }}
        >
          <label className="cloud-sync-label" htmlFor={fieldId}>
            Brainarium server address
          </label>
          <input
            aria-describedby={`${fieldId}-help`}
            autoCapitalize="none"
            autoComplete="url"
            autoCorrect="off"
            id={fieldId}
            placeholder="https://brainarium.<tailnet>.ts.net"
            ref={serverFieldRef}
            spellCheck={false}
            type="url"
            value={origin}
            onChange={(event) => {
              setOrigin(event.target.value);
              setVaults(undefined);
              setError(undefined);
            }}
          />
          <p className="cloud-sync-hint" id={`${fieldId}-help`}>
            {origin && addressProblem
              ? addressProblem
              : "The address of your own Brainarium server on your tailnet, then Find vaults."}
          </p>
          <div className="cloud-sync-actions">
            <button
              disabled={busy || addressProblem !== undefined}
              title={addressProblem}
              type="submit"
            >
              {busy && !vaults ? "Connecting…" : "Find vaults"}
            </button>
            <button type="button" onClick={() => setIsOpen(false)}>
              Cancel
            </button>
          </div>
          {vaults && (
            <CloudVaultChoices
              busy={busy}
              folderName={folderName}
              onLink={(vault, create) => void link(vault, create)}
              vaults={vaults}
            />
          )}
          {error && (
            <p className="error cloud-sync-error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
};
