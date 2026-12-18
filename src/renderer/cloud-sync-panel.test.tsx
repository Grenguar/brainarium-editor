import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { RecentVault } from "../shared/contracts/vault";
import {
  CloudVaultChoices,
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
