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

type LinkedStatus = Extract<CloudSyncStatus, { linked: true }>;

export type SyncSummary = {
  detail?: string;
  headline: string;
  tone: "ok" | "busy" | "warn" | "error";
};

/** Past this, "Up to date" would claim more than the app knows. */
const STALE_AFTER_MS = 10 * 60_000;

const clock = (iso: string, now: Date): string => {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return at.toDateString() === now.toDateString()
    ? time
    : `${at.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
};

/**
 * What the linked panel says. Quiet checks keep "Up to date"; only a pass
 * that moves files reads as syncing, with how far it has got.
 */
export const describeSync = (
  status: LinkedStatus,
  now: Date = new Date(),
): SyncSummary => {
  const conflicts =
    status.conflicts > 0
      ? `${status.conflicts} conflict ${status.conflicts === 1 ? "copy" : "copies"} saved next to the originals.`
      : undefined;
  if (status.state === "syncing") {
    const first = !status.lastSyncedAt;
    const progress = status.progress;
    return {
      detail: first ? "The first sync copies the whole folder." : undefined,
      headline: progress
        ? `${first ? "First sync" : "Syncing"} · ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()} files`
        : first
          ? "Starting the first sync…"
          : "Syncing…",
      tone: "busy",
    };
  }
  if (status.state === "offline") {
    return {
      detail: "Changes wait on this Mac until Tailscale reconnects.",
      headline: "Offline",
      tone: "warn",
    };
  }
  if (status.state === "error") {
    return {
      detail: status.message ?? "Sync did not finish. Try Sync now.",
      headline: "Sync stopped",
      tone: "error",
    };
  }
  if (!status.lastSyncedAt)
    return { headline: "Waiting to sync", tone: "busy" };
  const stale =
    now.getTime() - new Date(status.lastSyncedAt).getTime() > STALE_AFTER_MS;
  const details = [
    status.message,
    conflicts,
    stale
      ? `Last checked ${clock(status.lastSyncedAt, now)}.`
      : status.lastChangeAt
        ? `Last change synced ${clock(status.lastChangeAt, now)}.`
        : undefined,
  ].filter(Boolean);
  return {
    detail: details.length > 0 ? details.join(" ") : undefined,
    headline: "Up to date",
    tone: status.message || conflicts ? "warn" : "ok",
  };
};

const CloudIcon = (): React.JSX.Element => (
  <svg aria-hidden="true" className="cloud-sync-icon" viewBox="0 0 24 24">
    <path d="M7.5 18.5h9.25a4.25 4.25 0 0 0 .62-8.45A5.75 5.75 0 0 0 6.3 9.6 4.5 4.5 0 0 0 7.5 18.5Z" />
  </svg>
);

const hostOf = (origin: string): string => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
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
  const suggested =
    newVaultNameProblem(folderName, vaults) === undefined
      ? folderName
      : undefined;
  const create = (
    <CreateCloudVault
      busy={busy}
      onLink={onLink}
      suggested={suggested}
      vaults={vaults}
    />
  );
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
              className="cloud-sync-button cloud-sync-button-primary"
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
      {vaults.length > 0 ? (
        <details className="cloud-sync-more">
          <summary>Create a new cloud vault instead</summary>
          {create}
        </details>
      ) : (
        create
      )}
    </div>
  );
};

const CreateCloudVault = ({
  busy,
  onLink,
  suggested,
  vaults,
}: {
  busy: boolean;
  onLink: (vault: string, create: boolean) => void;
  suggested?: string;
  vaults: readonly RecentVault[];
}): React.JSX.Element => {
  const fieldId = useId();
  const [name, setName] = useState("");
  const problem = newVaultNameProblem(name, vaults);
  return (
    <>
      {suggested ? (
        <button
          className="cloud-sync-button"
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
            className="cloud-sync-button"
            disabled={busy || problem !== undefined}
            type="button"
            onClick={() => onLink(name, true)}
          >
            Create in the cloud
          </button>
        </div>
      )}
    </>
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
    const summary = describeSync(status);
    const progress = status.state === "syncing" ? status.progress : undefined;
    return (
      <section
        aria-label="Cloud sync"
        className="cloud-sync cloud-sync-linked"
        data-tone={summary.tone}
      >
        <div className="cloud-sync-header">
          <CloudIcon />
          <div className="cloud-sync-heading">
            <p className="cloud-sync-title">{status.vault}</p>
            <p className="cloud-sync-host" title={status.origin}>
              {hostOf(status.origin)}
            </p>
          </div>
        </div>
        <div className="cloud-sync-status" role="status">
          <p className="cloud-sync-state">
            <span aria-hidden="true" className="cloud-sync-dot" />
            {summary.headline}
          </p>
          {summary.detail && (
            <p className="cloud-sync-detail">{summary.detail}</p>
          )}
        </div>
        {progress && (
          <progress
            aria-label="Sync progress"
            className="cloud-sync-progress"
            max={progress.total}
            value={progress.done}
          />
        )}
        <div className="cloud-sync-actions">
          <button
            className="cloud-sync-button"
            disabled={busy || status.state === "syncing"}
            type="button"
            onClick={() =>
              void run(async () => setStatus(await api.syncCloudVaultNow()))
            }
          >
            Sync now
          </button>
          <button
            className="cloud-sync-button cloud-sync-button-quiet"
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
          <p className="error cloud-sync-error" role="alert">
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
          <CloudIcon />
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
              className={`cloud-sync-button${vaults ? "" : " cloud-sync-button-primary"}`}
              disabled={busy || addressProblem !== undefined}
              title={addressProblem}
              type="submit"
            >
              {busy && !vaults ? "Connecting…" : "Find vaults"}
            </button>
            <button
              className="cloud-sync-button cloud-sync-button-quiet"
              type="button"
              onClick={() => setIsOpen(false)}
            >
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
