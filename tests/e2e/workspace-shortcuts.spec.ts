import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";

const source = `# Reading source\n\n${Array.from(
  { length: 80 },
  (_, index) =>
    `Paragraph ${index + 1}: needle source text that keeps this document readable.`,
).join("\n\n")}\n\n![Fixture image](image.png)\n`;

const fixturePng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6owAAAABJRU5ErkJggg==",
  "base64",
);

const fixturePdf = (() => {
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>\nendobj\n",
    "4 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj\n",
  ];
  let source = "%PDF-1.4\n";
  const offsets = objects.map((object) => {
    const offset = Buffer.byteLength(source, "ascii");
    source += object;
    return offset;
  });
  const xrefOffset = Buffer.byteLength(source, "ascii");
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  source += offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(source, "ascii");
})();

let application: ElectronApplication | undefined;

/** A row of the file tree (role="tree"), by its file or folder name. */
const treeRow = (name: string) => {
  if (!page) throw new Error("Brainarium did not launch.");
  return page
    .getByRole("treeitem", { exact: true, name })
    .locator(".tree-row")
    .first();
};
let page: Page | undefined;
let fixtureRoot = "";
let userDataDirectory = "";
const githubPlanPath = "soroka-tech/projects/hackathons/webmcp/github-plan.md";
const githubPlanSource = "# GitHub plan\n\nShip the working plan first.\n";

async function packagedExecutable(): Promise<string> {
  if (process.platform !== "darwin") {
    throw new Error("Electron UI validation is currently run on macOS.");
  }
  const outputDirectory = path.join(process.cwd(), "out");
  const candidates = await readdir(outputDirectory);
  const packageDirectory = candidates.find((candidate) =>
    candidate.endsWith(`-darwin-${process.arch}`),
  );
  if (!packageDirectory)
    throw new Error("No packaged Brainarium app was found.");
  return path.join(
    outputDirectory,
    packageDirectory,
    "Brainarium.app",
    "Contents",
    "MacOS",
    "Brainarium",
  );
}

async function launch(): Promise<Page> {
  application = await electron.launch({
    args: [`--user-data-dir=${userDataDirectory}`],
    executablePath: await packagedExecutable(),
  });
  page = await application.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  return page;
}

test.beforeAll(async () => {
  fixtureRoot = await mkdtemp(path.join(os.tmpdir(), "brainarium-e2e-vault-"));
  userDataDirectory = await mkdtemp(
    path.join(os.tmpdir(), "brainarium-e2e-user-data-"),
  );
  await writeFile(path.join(fixtureRoot, "reading.md"), source, "utf8");
  await writeFile(path.join(fixtureRoot, "image.png"), fixturePng);
  await writeFile(path.join(fixtureRoot, "paper.pdf"), fixturePdf);
  await mkdir(path.join(fixtureRoot, path.dirname(githubPlanPath)), {
    recursive: true,
  });
  await writeFile(
    path.join(fixtureRoot, githubPlanPath),
    githubPlanSource,
    "utf8",
  );
  await writeFile(
    path.join(fixtureRoot, "skills-lock.json"),
    JSON.stringify({ name: "dark theme fixture", version: 1 }, null, 2),
    "utf8",
  );
  await mkdir(userDataDirectory, { recursive: true });
  await writeFile(
    path.join(userDataDirectory, "vault-session.json"),
    JSON.stringify({
      activeDocumentPath: "reading.md",
      scrollPositions: { "reading.md": 360 },
      vaultPath: fixtureRoot,
    }),
    "utf8",
  );
  await launch();
});

test.afterAll(async () => {
  await application?.close();
});

test("keeps search focused, copies plain source, and restores the reading workspace", async () => {
  if (!page) throw new Error("Brainarium did not launch.");

  await expect(
    page.getByRole("heading", { name: "Reading source" }),
  ).toBeVisible();
  const workspace = page.locator(".document-workspace");
  await expect
    .poll(() => workspace.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(200);

  await page.keyboard.press("Meta+Shift+F");
  const search = page.getByRole("searchbox", { name: "Search this vault" });
  await expect(search).toBeFocused();
  const searchForm = page.locator(".vault-search-form");
  const triggerBox = await page.locator(".vault-search-trigger").boundingBox();
  const formBox = await searchForm.boundingBox();
  const searchBox = await search.boundingBox();
  expect(formBox?.width).toBeGreaterThan(220);
  expect(
    Math.abs((formBox?.width ?? 0) - (triggerBox?.width ?? 0)),
  ).toBeLessThan(1);
  expect(searchBox?.width).toBeGreaterThan(150);
  expect(formBox?.y).toBeGreaterThan(
    (triggerBox?.y ?? 0) + (triggerBox?.height ?? 0),
  );
  await search.fill("needle");
  await search.press("Enter");
  await expect(
    page.getByRole("region", { name: "Vault search results" }),
  ).toContainText("Reading source");

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.keyboard.press("Meta+Shift+C");
  await expect
    .poll(() => page?.evaluate(() => navigator.clipboard.readText()))
    .toBe(source);

  await page
    .getByRole("heading", { name: "Reading source" })
    .evaluate((node) => {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(node);
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
  await page.keyboard.press("Meta+C");
  await expect
    .poll(() => page?.evaluate(() => navigator.clipboard.readText()))
    .toBe("Reading source");

  await workspace.evaluate((element) => {
    element.scrollTop = 520;
    element.dispatchEvent(new Event("scroll"));
  });
  await page.waitForTimeout(250);
  // Packaged builds have no Reload menu item, so reload the page directly;
  // the scroll position was saved when the workspace scrolled.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Reading source" }),
  ).toBeVisible();
  await expect
    .poll(() => workspace.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(400);

  // Appearance is System, Light, or Dark; choose Dark explicitly.
  await page.getByRole("button", { name: "Appearance" }).click();
  const appearanceMenu = page.getByRole("menu", { name: "Appearance" });
  await expect(
    appearanceMenu.getByRole("menuitemradio", { name: "System" }),
  ).toHaveAttribute("aria-checked", "true");
  await appearanceMenu.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await treeRow("skills-lock.json").click();
  const jsonSource = page.locator(".document-source");
  await expect(jsonSource).toBeVisible();
  await expect(jsonSource).toContainText("dark theme fixture");
  await expect
    .poll(() =>
      jsonSource.evaluate((element) => {
        const style = window.getComputedStyle(element);
        return { background: style.backgroundColor, color: style.color };
      }),
    )
    .toEqual({ background: "rgb(40, 49, 46)", color: "rgb(230, 238, 232)" });
});

test("decodes verified images in Markdown and the standalone image preview", async () => {
  if (!page) throw new Error("Brainarium did not launch.");

  await treeRow("reading.md").click();
  const embedded = page.getByRole("img", { name: "Fixture image" });
  await expect(embedded).toBeVisible();
  await expect
    .poll(() =>
      embedded.evaluate((image) => ({
        complete: image.complete,
        naturalWidth: image.naturalWidth,
      })),
    )
    .toEqual({ complete: true, naturalWidth: 1 });

  await treeRow("image.png").click();
  await expect(
    page.getByRole("region", { name: "Image preview" }),
  ).toBeVisible();
  const standalone = page.getByRole("img", { name: "image" });
  await expect
    .poll(() =>
      standalone.evaluate((image) => ({
        complete: image.complete,
        naturalWidth: image.naturalWidth,
      })),
    )
    .toEqual({ complete: true, naturalWidth: 1 });
});

test("opens a verified PDF in the local read-only preview without a file URL", async () => {
  if (!page) throw new Error("Brainarium did not launch.");

  await treeRow("paper.pdf").click();
  const preview = page.getByRole("region", { name: "PDF preview" });
  await expect(preview).toBeVisible();
  const viewer = page.getByLabel("paper PDF page 1");
  await expect(viewer).toBeVisible();
  await expect(page.getByText("Page 1 of 1")).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom in PDF" })).toBeEnabled();
  const frame = page.locator(".pdf-preview-frame");
  const widthBeforeZoom = (await viewer.boundingBox())?.width ?? 0;
  await page.getByRole("button", { name: "Zoom in PDF" }).click();
  await expect
    .poll(async () => (await viewer.boundingBox())?.width ?? 0)
    .toBeGreaterThan(widthBeforeZoom);
  await page.getByRole("button", { name: "Fit PDF page" }).click();
  await expect
    .poll(async () => {
      const [canvas, container] = await Promise.all([
        viewer.boundingBox(),
        frame.boundingBox(),
      ]);
      return (canvas?.width ?? Infinity) <= (container?.width ?? 0);
    })
    .toBe(true);
  await expect
    .poll(async () => (await viewer.boundingBox())?.width ?? Infinity)
    .toBeLessThan(widthBeforeZoom * 1.1);
  await page.keyboard.press("Meta+Equal");
  await expect
    .poll(async () => (await viewer.boundingBox())?.width ?? 0)
    .toBeGreaterThan(widthBeforeZoom);
  await page.keyboard.press("Meta+0");
  await expect
    .poll(async () => (await viewer.boundingBox())?.width ?? Infinity)
    .toBeLessThan(widthBeforeZoom * 1.1);
  await expect
    .poll(() =>
      page
        ?.locator(".document-workspace")
        .evaluate(
          (workspace) => workspace.scrollWidth <= workspace.clientWidth + 1,
        ),
    )
    .toBe(true);
});

test("shows readable blocks changed by an external writer until explicitly reviewed", async () => {
  if (!page) throw new Error("Brainarium did not launch.");

  await treeRow("reading.md").click();
  await writeFile(
    path.join(fixtureRoot, "reading.md"),
    source.replace(
      "Paragraph 1: needle source text that keeps this document readable.",
      "Paragraph 1: revised source text that keeps this document readable.",
    ),
    "utf8",
  );

  await expect(
    page.getByText(
      "Updated since you last reviewed — open Read mode to inspect it.",
    ),
  ).toBeVisible();
  const review = page.getByRole("complementary", {
    name: "Changes since you last reviewed",
  });
  await expect(review).toContainText("Updated paragraph");
  await expect(review).toContainText("revised source text");
  const reviewWidth = await review.boundingBox();
  expect(reviewWidth?.width).toBeGreaterThanOrEqual(544);
  const resizeHandle = page.getByRole("separator", {
    name: "Resize change review panel",
  });
  const widthBeforeKeyboardResize = Number(
    await resizeHandle.getAttribute("aria-valuenow"),
  );
  await resizeHandle.press("ArrowLeft");
  await expect(resizeHandle).toHaveAttribute(
    "aria-valuenow",
    String(widthBeforeKeyboardResize + 32),
  );
  await expect(
    page.getByRole("treeitem", { exact: true, name: "reading.md" }),
  ).toHaveAccessibleDescription("Changed since reviewed");

  await review.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator(".file-tree .tree-change-dot")).toHaveCount(0);
});

test("reveals changed nested files and offers copy actions from their context menu", async () => {
  if (!page) throw new Error("Brainarium did not launch.");

  await writeFile(
    path.join(fixtureRoot, githubPlanPath),
    "# GitHub plan\n\nShip the revised working plan first.\n",
    "utf8",
  );

  for (const name of ["soroka-tech", "projects", "hackathons", "webmcp"]) {
    await expect(
      page.getByRole("treeitem", { exact: true, name }),
    ).toHaveAttribute("aria-expanded", "true");
  }
  await expect(
    page.getByRole("treeitem", { exact: true, name: "github-plan.md" }),
  ).toHaveAccessibleDescription("Changed since reviewed");
  const githubPlan = treeRow("github-plan.md");
  await expect(githubPlan).toBeVisible();

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await githubPlan.click({ button: "right" });
  const menu = page.getByRole("menu", {
    name: `Actions for ${githubPlanPath}`,
  });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Copy full path" }).click();
  await expect
    .poll(() => page?.evaluate(() => navigator.clipboard.readText()))
    .toBe(path.join(await realpath(fixtureRoot), githubPlanPath));

  await githubPlan.click({ button: "right" });
  await page
    .getByRole("menu", { name: `Actions for ${githubPlanPath}` })
    .getByRole("menuitem", { name: "Copy content" })
    .click();
  await expect
    .poll(() => page?.evaluate(() => navigator.clipboard.readText()))
    .toBe("# GitHub plan\n\nShip the revised working plan first.\n");
});

test("exports a vault document to a PDF the user chooses a location for", async () => {
  if (!page || !application) throw new Error("Brainarium did not launch.");

  const target = path.join(
    await mkdtemp(path.join(os.tmpdir(), "brainarium-pdf-")),
    "export.pdf",
  );
  // The save dialog is native, so Playwright cannot drive it. Stubbing it in
  // the main process keeps the rest of the path — IPC, the authoritative
  // re-read, the hidden print window, and the disk write — genuinely exercised.
  await application.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, target);

  await treeRow("github-plan.md").click({ button: "right" });
  await page
    .getByRole("menu", { name: `Actions for ${githubPlanPath}` })
    .getByRole("menuitem", { name: "Export to PDF" })
    .click();

  await expect
    .poll(
      async () => {
        try {
          return (await readFile(target)).subarray(0, 5).toString("ascii");
        } catch {
          return "";
        }
      },
      { timeout: 20_000 },
    )
    .toBe("%PDF-");
});

test("runs the native menu and the macOS shortcuts without hijacking text editing", async () => {
  if (!page || !application) throw new Error("Brainarium did not launch.");

  await expect
    .poll(() =>
      page?.evaluate(() => [...document.documentElement.classList].sort()),
    )
    .toEqual(expect.arrayContaining(["is-electron", "platform-darwin"]));

  // A full application menu replaces Electron's default one.
  const menuLabels = await application.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.items.map((item) => item.label),
  );
  expect(menuLabels).toEqual([
    "Brainarium",
    "File",
    "Edit",
    "View",
    "Window",
    "Help",
  ]);
  const menuItem = (id: string) =>
    application?.evaluate(({ Menu }, itemId) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById(itemId);
      return item
        ? {
            accelerator: item.accelerator,
            checked: item.checked,
            enabled: item.enabled,
            label: item.label,
          }
        : undefined;
    }, id);
  expect(await menuItem("toggleDevTools")).toBe(undefined);

  await treeRow("reading.md").click();
  await expect(
    page.getByRole("heading", { name: "Reading source" }),
  ).toBeVisible();
  await expect.poll(() => menuItem("save")).toMatchObject({ enabled: false });
  await expect
    .poll(() => menuItem("findNext"))
    .toMatchObject({ accelerator: "CmdOrCtrl+G", enabled: true });

  // The window title and proxy icon follow the open document.
  const readingPath = path.join(await realpath(fixtureRoot), "reading.md");
  await expect
    .poll(() =>
      application?.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0];
        return {
          file: window.getRepresentedFilename(),
          title: window.getTitle(),
        };
      }),
    )
    .toEqual({ file: readingPath, title: "reading" });

  // The native appearance follows the in-app theme (dark, from the first
  // test). The source is "dark", or "system" when the system is already dark.
  await expect
    .poll(() =>
      application?.evaluate(({ nativeTheme }) => ({
        dark: nativeTheme.shouldUseDarkColors,
        followsApp: ["dark", "system"].includes(nativeTheme.themeSource),
      })),
    )
    .toEqual({ dark: true, followsApp: true });

  // Shortcut hints move out of accessible names into aria-keyshortcuts.
  const copyButton = page.getByRole("button", {
    exact: true,
    name: "Copy document content",
  });
  await expect(copyButton).toHaveAttribute("aria-keyshortcuts", "Meta+Shift+C");
  await expect(copyButton).toHaveAttribute(
    "title",
    "Copy document content (⇧⌘C)",
  );

  // ⌘C with nothing selected leaves the clipboard alone.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(async () => {
    window.getSelection()?.removeAllRanges();
    (document.activeElement as HTMLElement | null)?.blur();
    await navigator.clipboard.writeText("clipboard sentinel");
  });
  await page.keyboard.press("Meta+C");
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "clipboard sentinel",
  );

  // ⌘G and ⇧⌘G belong to Find; they never open the graph.
  await page.keyboard.press("Meta+F");
  const find = page.getByRole("searchbox", { name: "Find in file" });
  await expect(find).toBeFocused();
  await find.fill("needle");
  await page.keyboard.press("Meta+G");
  await page.keyboard.press("Meta+G");
  await page.keyboard.press("Meta+Shift+G");
  await expect(find).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vault graph" })).toHaveCount(
    0,
  );

  // ⌥← inside a text field moves the caret, not the history.
  await treeRow("skills-lock.json").click();
  await treeRow("reading.md").click();
  await page.keyboard.press("Meta+F");
  await expect(find).toBeFocused();
  await find.press("Alt+ArrowLeft");
  await expect(
    page.getByRole("heading", { name: "Reading source" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // ⌘[ outside text goes back through the documents opened from the tree.
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Meta+BracketLeft");
  await expect(page.locator(".document-source")).toContainText(
    "dark theme fixture",
  );
  await page.keyboard.press("Meta+BracketRight");
  await expect(
    page.getByRole("heading", { name: "Reading source" }),
  ).toBeVisible();

  // ⌥⌘G opens the graph and ⇧⌥⌘G the vault connections.
  await page.keyboard.press("Meta+Alt+G");
  await expect(
    page.getByRole("heading", { name: "Vault graph" }),
  ).toBeVisible();
  await page.keyboard.press("Meta+Alt+Shift+G");
  await expect(
    page.getByRole("heading", { exact: true, name: "Connections" }),
  ).toBeVisible();

  // A menu click runs the same action as the shortcut.
  await application.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById("showChanges")?.click();
  });
  await expect(page.getByRole("region", { name: "Changes" })).toBeVisible();
  await expect
    .poll(() => menuItem("showChanges"))
    .toMatchObject({ checked: true });

  // ⌃⌘S hides and shows the sidebar; the menu item follows.
  const sidebar = page.locator(".vault-sidebar");
  await page.keyboard.press("Control+Meta+S");
  await expect(sidebar).toHaveClass(/is-collapsed/);
  await expect
    .poll(() => menuItem("toggleSidebar"))
    .toMatchObject({ label: "Show Sidebar" });
  await page.keyboard.press("Control+Meta+S");
  await expect(sidebar).not.toHaveClass(/is-collapsed/);
});

test("opens a file dropped from disk and refuses files built in script", async () => {
  if (!page) throw new Error("Brainarium did not launch.");

  await treeRow("skills-lock.json").click();
  await expect(page.locator(".document-source")).toBeVisible();

  // A file the page builds itself has no path on disk, so nothing opens.
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["# planted"], "planted.md"));
    window.dispatchEvent(
      new DragEvent("drop", { cancelable: true, dataTransfer: transfer }),
    );
  });
  await expect(page.getByRole("alert")).toContainText(
    "Brainarium opens a folder as a vault",
  );

  // A file chosen from disk carries its path, like one dropped from Finder.
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.id = "e2e-drop-source";
    input.type = "file";
    input.hidden = true;
    document.body.append(input);
  });
  await page
    .locator("#e2e-drop-source")
    .setInputFiles(path.join(fixtureRoot, "reading.md"));
  await page.evaluate(() => {
    const input = document.getElementById(
      "e2e-drop-source",
    ) as HTMLInputElement;
    const transfer = new DataTransfer();
    if (input.files?.[0]) transfer.items.add(input.files[0]);
    window.dispatchEvent(
      new DragEvent("drop", { cancelable: true, dataTransfer: transfer }),
    );
    input.remove();
  });
  await expect(
    page.getByRole("heading", { name: "Reading source" }),
  ).toBeVisible();
});

test("drives the file tree, its menu, quick open, and View ▸ Appearance from the keyboard", async () => {
  if (!page || !application) throw new Error("Brainarium did not launch.");

  const tree = page.getByRole("tree", { name: "Vault files" });
  const reading = page.getByRole("treeitem", {
    exact: true,
    name: "reading.md",
  });
  await reading.focus();
  await expect(reading).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("Home");
  const root = tree.getByRole("treeitem").first();
  await expect(root).toBeFocused();
  await expect(root).toHaveAttribute("aria-level", "1");
  // Type-ahead jumps to the file, Return opens it.
  await page.keyboard.type("skil");
  const json = page.getByRole("treeitem", {
    exact: true,
    name: "skills-lock.json",
  });
  await expect(json).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".document-source")).toContainText(
    "dark theme fixture",
  );
  await expect(json).toHaveAttribute("aria-selected", "true");

  // Shift+F10 opens the same menu as a right-click; Escape returns focus.
  await json.focus();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Actions for skills-lock.json" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    menu.getByRole("menuitem", { name: "Copy full path" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(json).toBeFocused();

  // Space previews without opening.
  await reading.focus();
  await page.keyboard.press(" ");
  await expect(
    page.getByRole("region", { name: "Quick preview" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // Quick open is a modal dialog with a combobox and returns focus.
  await page.keyboard.press("Meta+P");
  const dialog = page.getByRole("dialog", { name: "Quick open" });
  await expect(dialog).toBeVisible();
  const combo = dialog.getByRole("combobox");
  await expect(combo).toBeFocused();
  await combo.fill("github");
  await expect(combo).toHaveAttribute("aria-activedescendant", /option-0$/);
  await expect(dialog.getByRole("option", { selected: true })).toContainText(
    "github-plan",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // The native menu offers the same three-way appearance.
  const appearance = await application.evaluate(({ Menu }) =>
    ["appearanceSystem", "appearanceLight", "appearanceDark"].map((id) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById(id);
      return item ? { checked: item.checked, type: item.type } : undefined;
    }),
  );
  expect(appearance).toEqual([
    { checked: false, type: "radio" },
    { checked: false, type: "radio" },
    { checked: true, type: "radio" },
  ]);
  await application.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send("shell:menuCommand", {
      action: "appearanceSystem",
    });
  });
  await expect
    .poll(() =>
      application?.evaluate(({ nativeTheme }) => nativeTheme.themeSource),
    )
    .toBe("system");
});

// Appended last on purpose: marking every note reviewed clears the change
// state that the earlier tests in this file establish and assert against.
// Playwright runs one shared Electron instance in file order, so any test
// placed after this one would start from an empty Changes inbox.
test("counts changed notes per folder and clears them from the Changes inbox", async () => {
  if (!page) throw new Error("Brainarium did not launch.");

  const changedFolder = page.getByRole("treeitem", {
    exact: true,
    name: "soroka-tech",
  });
  await expect(changedFolder).toHaveAccessibleDescription(
    "1 changed since reviewed",
  );

  await page.keyboard.press("Meta+Shift+U");
  const changes = page.getByRole("region", { name: "Changes" });
  await expect(changes).toBeVisible();
  await expect(
    changes.getByRole("button", { name: githubPlanPath }),
  ).toBeVisible();
  await expect(changes.getByText("Markdown notes only")).toBeVisible();

  await changes.getByRole("button", { name: "Mark all as read" }).click();
  await changes
    .getByRole("button", { name: "Confirm mark all as read" })
    .click();

  await expect(
    changes.getByText("No changes since you last reviewed."),
  ).toBeVisible();
  await expect(page.locator(".file-tree .tree-change-dot")).toHaveCount(0);
  await expect(changedFolder).not.toHaveAccessibleDescription(
    "1 changed since reviewed",
  );
});
