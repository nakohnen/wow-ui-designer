// Smoke test: open the built editor against a mocked server, add a button by
// drag and drop, move it, and check the ops it sends. Also takes screenshots
// for a look by eye (set SHOTS to a folder to keep them).
import { expect, test, type Page } from "@playwright/test";

const SHOTS = process.env.SHOTS ?? "test-results/shots";

// What newLayout("Main") gives: a 400x300 window centred on the screen.
const MAIN = {
  version: 1,
  name: "Main",
  root: "window",
  widgets: {
    window: { id: "window", type: "Window", children: [], anchors: [], size: { w: 400, h: 300 }, props: { title: "Main" }, scripts: {} },
  },
};

async function mockServer(page: Page) {
  const sent: any[][] = [];
  const sockets: { send: (m: string) => void }[] = [];
  await page.route("**/api/layouts", (r) => r.fulfill({ json: ["Main"] }));
  await page.route("**/api/layouts/Main", (r) => r.fulfill({ json: MAIN }));
  await page.route("**/api/layouts/Main/ops", async (r) => {
    sent.push(r.request().postDataJSON().ops);
    await r.fulfill({ json: { ok: true, issues: [] } });
  });
  await page.route("**/api/layouts/Main/generate", (r) =>
    r.fulfill({ json: { files: ["MyAddon/UI/Main.lua", "MyAddon/UI/MainHandlers.lua"] } }),
  );
  await page.routeWebSocket("**/ws", (ws) => {
    sockets.push(ws);
  });
  return { sent, sockets };
}

async function view(page: Page) {
  const c = page.getByTestId("canvas");
  const box = (await c.boundingBox())!;
  const zoom = Number(await c.getAttribute("data-zoom"));
  const x = Number(await c.getAttribute("data-pan-x"));
  const y = Number(await c.getAttribute("data-pan-y"));
  // From screen units to page pixels.
  return { zoom, px: (wx: number) => box.x + x + wx * zoom, py: (wy: number) => box.y + y + wy * zoom };
}

test("add a button by drag and drop, move it, generate", async ({ page }) => {
  const { sent, sockets } = await mockServer(page);
  await page.goto("/#/Main");
  await expect(page.getByTestId("tree-window")).toBeVisible();
  await expect(page.locator(".live.on")).toBeVisible();
  await page.getByLabel("Grid").uncheck();

  // The window is 400x300 centred on 1366x768: its top left is (483, 234).
  const v = await view(page);
  const drop = { x: v.px(483 + 120), y: v.py(234 + 100) };
  const canvasBox = (await page.getByTestId("canvas").boundingBox())!;
  await page
    .locator('.palette-item[data-type="Button"]')
    .dragTo(page.getByTestId("canvas"), { targetPosition: { x: drop.x - canvasBox.x, y: drop.y - canvasBox.y } });

  await expect.poll(() => sent.length).toBe(1);
  const add = sent[0][0];
  expect(add.op).toBe("add");
  expect(add.widget).toMatchObject({ id: "button1", type: "Button", parent: "window" });
  const a0 = add.widget.anchors[0];
  expect(a0).toMatchObject({ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT" });
  // Centred on the drop point: 120 - w/2 from the left, 100 - h/2 down (y up, so negative).
  const { w, h } = add.widget.size;
  expect(Math.abs(a0.x - (120 - w / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(a0.y - -(100 - h / 2))).toBeLessThanOrEqual(1);
  await expect(page.getByTestId("tree-button1")).toHaveClass(/selected/);

  // Move it 60 right and 40 down (screen units).
  await page.mouse.move(drop.x, drop.y);
  await page.mouse.down();
  await page.mouse.move(drop.x + 30 * v.zoom, drop.y + 20 * v.zoom, { steps: 4 });
  await page.mouse.move(drop.x + 60 * v.zoom, drop.y + 40 * v.zoom, { steps: 4 });
  await page.screenshot({ path: `${SHOTS}/1-dragging.png` });
  await page.mouse.up();

  await expect.poll(() => sent.length).toBe(2);
  const move = sent[1][0];
  expect(move).toMatchObject({ op: "update", id: "button1" });
  const a1 = move.set.anchors[0];
  const slack = 6 / v.zoom + 1; // edge snapping may pull it a little
  expect(Math.abs(a1.x - (a0.x + 60))).toBeLessThanOrEqual(slack);
  expect(Math.abs(a1.y - (a0.y - 40))).toBeLessThanOrEqual(slack);
  expect(a1).toMatchObject({ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT" });
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await expect(page.getByLabel("Anchor 1 x")).toHaveValue(String(a1.x));
  await page.screenshot({ path: `${SHOTS}/2-moved-selected.png` });

  // Bind its OnClick with the suggested name.
  await page.getByRole("button", { name: "Bind OnClick" }).click();
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2]).toEqual([{ op: "setScript", id: "button1", script: "OnClick", binding: { handler: "OnButton1Click" } }]);

  // Undo the binding: the inverse op goes out.
  await page.keyboard.press("Control+z");
  await expect.poll(() => sent.length).toBe(4);
  expect(sent[3]).toEqual([{ op: "setScript", id: "button1", script: "OnClick", binding: null }]);

  // A change from MCP arrives over the WebSocket: it shows and flashes.
  const theirs = structuredClone(MAIN) as any;
  theirs.widgets.window.children = ["button1", "title2"];
  theirs.widgets.button1 = { ...add.widget, anchors: [a1], children: [] };
  theirs.widgets.title2 = {
    id: "title2",
    type: "Text",
    parent: "window",
    children: [],
    anchors: [{ point: "TOP", relativeTo: "$parent", relativePoint: "TOP", x: 0, y: -40 }],
    props: { text: "Added by MCP" },
    scripts: {},
  };
  for (const s of sockets) s.send(JSON.stringify({ type: "layout", name: "Main", layout: theirs, by: "mcp" }));
  await expect(page.getByTestId("tree-title2")).toBeVisible();
  await expect(page.locator(".overlay .flash")).toHaveCount(1);
  await expect(page.getByTestId("tree-button1")).toHaveClass(/selected/);
  await page.screenshot({ path: `${SHOTS}/3-live-flash.png` });

  // Generate Lua shows both files; Write to addon asks the server.
  await page.getByRole("button", { name: "Generate Lua" }).click();
  await expect(page.getByRole("button", { name: "Main.lua", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "MainHandlers.lua" })).toBeVisible();
  await expect(page.getByTestId("generated-code")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/4-generate.png` });
  await page.getByRole("button", { name: "Write to addon" }).click();
  await expect(page.getByText("Written: MyAddon/UI/Main.lua")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByTestId("issues-button").click();
  await page.screenshot({ path: `${SHOTS}/5-issues.png` });
});

test("drop the auction house on a fresh layout, add a tab to it", async ({ page }) => {
  const { sent } = await mockServer(page);
  await page.goto("/#/Main");
  await expect(page.getByTestId("tree-window")).toBeVisible();
  await expect(page.locator(".live.on")).toBeVisible();

  // The palette's game frames section; drop the auction house on the canvas.
  await expect(page.getByText("Game frames")).toBeVisible();
  const canvasBox = (await page.getByTestId("canvas").boundingBox())!;
  await page
    .locator('.palette-item[data-game-frame="AuctionHouseFrame"]')
    .dragTo(page.getByTestId("canvas"), { targetPosition: { x: canvasBox.width / 2, y: canvasBox.height / 2 } });
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0][0]).toMatchObject({ op: "update", id: "window", set: { type: "GameFrame", props: { frame: "AuctionHouseFrame" }, size: { w: 800, h: 538 } } });
  expect(sent[0][1]).toEqual({ op: "rename", id: "window", to: "auctionHouse" });
  await expect(page.getByTestId("tree-auctionHouse")).toBeVisible();
  await expect(page.getByTestId("game-frame-info")).toContainText("Blizzard_AuctionHouseUI");
  // The stand-in is drawn plainly, hatched.
  await expect(page.locator('.stage g[data-type="GameFrame"]')).toHaveCount(1);
  await expect(page.locator(".stage").getByText("Auction House", { exact: true }).last()).toBeVisible();

  // A GameTab dropped on it joins its tab row.
  const v = await view(page);
  await page
    .locator('.palette-item[data-type="GameTab"]')
    .dragTo(page.getByTestId("canvas"), { targetPosition: { x: v.px(16 + 400) - canvasBox.x, y: v.py(116 + 300) - canvasBox.y } });
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1][0]).toMatchObject({ op: "add", widget: { id: "gameTab1", type: "GameTab", parent: "auctionHouse" } });
  await expect(page.locator('.stage g[data-type="GameTab"]')).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/6-game-frame.png` });
});

test("drop a Table, see its sample rows, add a column in the inspector", async ({ page }) => {
  const { sent } = await mockServer(page);
  await page.goto("/#/Main");
  await expect(page.getByTestId("tree-window")).toBeVisible();
  await expect(page.locator(".live.on")).toBeVisible();

  const v = await view(page);
  const canvasBox = (await page.getByTestId("canvas").boundingBox())!;
  await page
    .locator('.palette-item[data-type="Table"]')
    .dragTo(page.getByTestId("canvas"), { targetPosition: { x: v.px(483 + 200) - canvasBox.x, y: v.py(234 + 150) - canvasBox.y } });
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0][0]).toMatchObject({ op: "add", widget: { type: "Table", parent: "window" } });
  const id = sent[0][0].widget.id as string;
  // drawn with headings and sample rows by column kind (items in their quality's colour)
  const table = page.locator(`.stage g[data-id="${id}"]`);
  await expect(table.getByText("Price", { exact: true }).last()).toBeVisible();
  await expect(table.locator('text[fill="#1eff00"]').first()).toHaveText("Arcanite Bar");

  // the inspector edits its columns
  await expect(page.getByTestId("column-3")).toBeVisible();
  await page.getByText("Add column").click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1][0]).toMatchObject({ op: "setProps", id, props: { columns: expect.arrayContaining([{ key: "col4", title: "Column" }]) } });
  await page.screenshot({ path: `${SHOTS}/7-table.png` });
});

test("drop an ItemGrid and an ItemSlot, see the bag's sample items", async ({ page }) => {
  const { sent } = await mockServer(page);
  await page.goto("/#/Main");
  await expect(page.getByTestId("tree-window")).toBeVisible();
  await expect(page.locator(".live.on")).toBeVisible();

  const v = await view(page);
  const canvasBox = (await page.getByTestId("canvas").boundingBox())!;
  await page
    .locator('.palette-item[data-type="ItemGrid"]')
    .dragTo(page.getByTestId("canvas"), { targetPosition: { x: v.px(483 + 200) - canvasBox.x, y: v.py(234 + 150) - canvasBox.y } });
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0][0]).toMatchObject({ op: "add", widget: { type: "ItemGrid", parent: "window" } });
  const id = sent[0][0].widget.id as string;
  // made-up items: a quality border on the uncommon ones, stack counts
  const grid = page.locator(`.stage g[data-id="${id}"]`);
  await expect(grid.locator('rect[stroke="#1eff00"]').first()).toBeAttached();
  await expect(grid.getByText("20", { exact: true }).first()).toBeAttached();

  await page
    .locator('.palette-item[data-type="ItemSlot"]')
    .dragTo(page.getByTestId("canvas"), { targetPosition: { x: v.px(483 + 30) - canvasBox.x, y: v.py(234 + 40) - canvasBox.y } });
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1][0]).toMatchObject({ op: "add", widget: { type: "ItemSlot", size: { w: 37, h: 37 } } });
  await page.screenshot({ path: `${SHOTS}/8-item-grid.png` });
});
