import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { RecentVault } from "../shared/contracts/vault";
import {
  CloudVaultChoices,
  describeSync,
  newVaultNameProblem,
  serverAddressProblem,
} from "./cloud-sync-panel";

const vault = (id: string): RecentVault => ({
  id,
  name: id,
  lastOpenedAt: "2026-12-18T00:00:00.000Z",
});

const render = (folderName: string, vaults: RecentVault[]): string =>
  renderToStaticMarkup(
    <CloudVaultChoices
      busy={false}
      folderName={folderName}
      onLink={vi.fn()}
      vaults={vaults}
    />,
  );

describe("cloud vault choices", () => {
  it("says so when the server has no vaults, and still offers to create one", () => {
    const markup = render("Journal", []);
    expect(markup).toContain("No vaults on this server yet.");
    expect(markup).toContain("Create “Journal” in the cloud");
    expect(markup).not.toContain("Link to");
  });

  it("lists the server's vaults next to the create choice", () => {
    const markup = render("Journal", [vault("Work"), vault("Home")]);
    expect(markup).toContain("2 vaults on this server.");
    expect(markup).toContain("Link to Work");
    expect(markup).toContain("Link to Home");
    expect(markup).toContain("Create “Journal” in the cloud");
  });

  it("asks for a name when the folder name cannot be a cloud vault or is taken", () => {
    for (const markup of [
      render(".hidden", []),
      render("Journal", [vault("Journal")]),
    ]) {
      expect(markup).toContain("New cloud vault name");
      expect(markup).toMatch(
        /<button[^>]*disabled=""[^>]*>Create in the cloud/,
      );
    }
  });

  it("validates a new vault name", () => {
    expect(newVaultNameProblem("", [])).toBe("Name the new cloud vault.");
    expect(newVaultNameProblem("a/b", [])).toMatch(/without slashes/);
    expect(newVaultNameProblem(" padded", [])).toMatch(/surrounding spaces/);
    expect(newVaultNameProblem("Work", [vault("Work")])).toMatch(/exists/);
    expect(newVaultNameProblem("Notes 2027", [vault("Work")])).toBeUndefined();
  });

  it("explains what the server field expects", () => {
    expect(serverAddressProblem("")).toBe(
      "Enter your Brainarium server address.",
    );
    expect(serverAddressProblem("brainarium.tailnet.ts.net")).toMatch(
      /https:\/\//,
    );
    expect(serverAddressProblem("http://example.com")).toMatch(/https:\/\//);
    expect(
      serverAddressProblem("https://brainarium.tailnet.ts.net"),
    ).toBeUndefined();
  });
});

describe("sync status wording", () => {
  const now = new Date("2026-12-21T18:30:00");
  const linked = {
    conflicts: 0,
    linked: true as const,
    origin: "https://brainarium.example.ts.net",
    state: "idle" as const,
    vault: "brain",
  };
  const clock = (iso: string) =>
    new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

  it("reads as up to date after quiet checks, with the last real change", () => {
    const summary = describeSync(
      {
        ...linked,
        lastChangeAt: new Date("2026-12-21T18:17:00").toISOString(),
        lastSyncedAt: new Date("2026-12-21T18:29:00").toISOString(),
      },
      now,
    );
    expect(summary.headline).toBe("Up to date");
    expect(summary.tone).toBe("ok");
    expect(summary.detail).toBe(
      `Last change synced ${clock("2026-12-21T18:17:00")}.`,
    );
  });

  it("shows how far a pass that moves files has got", () => {
    expect(
      describeSync(
        {
          ...linked,
          lastSyncedAt: now.toISOString(),
          progress: { done: 3, total: 12 },
          state: "syncing",
        },
        now,
      ),
    ).toMatchObject({ headline: "Syncing · 3 of 12 files", tone: "busy" });
    expect(
      describeSync(
        { ...linked, progress: { done: 0, total: 2502 }, state: "syncing" },
        now,
      ).headline,
    ).toMatch(/^First sync · 0 of 2[,.\u00a0\u202f]?502 files$/);
  });

  it("admits when a check is old, offline, or failed", () => {
    expect(
      describeSync(
        {
          ...linked,
          lastSyncedAt: new Date("2026-12-21T17:00:00").toISOString(),
        },
        now,
      ).detail,
    ).toBe(`Last checked ${clock("2026-12-21T17:00:00")}.`);
    expect(describeSync({ ...linked, state: "offline" }, now)).toMatchObject({
      headline: "Offline",
      tone: "warn",
    });
    expect(
      describeSync({ ...linked, message: "Boom.", state: "error" }, now),
    ).toMatchObject({
      detail: "Boom.",
      headline: "Sync stopped",
      tone: "error",
    });
  });
});
