// The game-frame catalog: the game's own windows a layout can change (add a
// resize grip, a tab, buttons anchored to their parts). Each entry says
// what the window is called, which Blizzard addon makes it (when it's
// loaded later), its usual size, how it switches its tabs, and the named
// regions widgets may anchor to.
//
// Checked for WoW Forever 1.60.1 (Interface 16001, the modern UI): the
// Blizzard addon names appear in its Wow.exe; the frame names and the
// tab systems come from the modern UI code other addons on this client use
// (AuctionHouseFrame and its tabs from LibAHTab, PlayerSpellsFrame from an
// addon written for Forever). Sizes and tab names are look-alike guesses
// where an entry's `uncertain` says so: only the game can confirm them.
// A layout may give its GameFrame a size of its own to match the game.

import type { Anchor, GameFrameSpec, GameRegion, Point, Rect } from "./types.js";
import { fontStyle, measureText } from "./font.js";

/** The game's tabs under a frame: their height, how far they hang, their widths. */
export const GAME_TAB = {
  /** x of the first tab from the frame's left edge. */
  firstX: 20,
  /** Their top sits this far above the frame's bottom edge (they hang under it). */
  overlap: 2,
  h: 32,
  minW: 70,
  /** Room on each side of the text. */
  pad: 20,
  font: "GameFontNormalSmall",
};

/** The width of a game tab with this text (PanelTemplates_TabResize(tab, 20, nil, 70), as LibAHTab sizes them). */
export function gameTabWidth(text: string): number {
  return Math.max(GAME_TAB.minW, Math.ceil(measureText(text, fontStyle(GAME_TAB.font).size)) + GAME_TAB.pad * 2);
}

const close: GameRegion = {
  name: "closeButton",
  description: "The close button at its top right (the game's CloseButton).",
  anchors: [{ point: "TOPRIGHT", x: 0, y: 0 }],
  size: { w: 24, h: 24 },
  key: "CloseButton",
};
const title: GameRegion = {
  name: "titleBar",
  description: "The title bar along its top (right of the portrait, left of the close button).",
  anchors: [
    { point: "TOPLEFT", x: 60, y: 0 },
    { point: "TOPRIGHT", x: -24, y: 0 },
  ],
  size: { h: 22 },
};
const titleNoPortrait: GameRegion = { ...title, anchors: [{ point: "TOPLEFT", x: 4, y: 0 }, { point: "TOPRIGHT", x: -24, y: 0 }] };
const below: GameRegion = {
  name: "below",
  description: "The strip under the frame, where its tabs hang (as tall as a tab).",
  anchors: [
    { point: "TOPLEFT", relativePoint: "BOTTOMLEFT", x: 0, y: GAME_TAB.overlap },
    { point: "TOPRIGHT", relativePoint: "BOTTOMRIGHT", x: 0, y: GAME_TAB.overlap },
  ],
  size: { h: GAME_TAB.h },
};
const lastTab: GameRegion = {
  name: "lastTab",
  description: "The last of the game's own tabs: anchor TOPLEFT to its TOPRIGHT to sit right after the tabs.",
  anchors: [],
  key: "Tabs.#last",
};
const content = (left: number, top: number, right: number, bottom: number, what = "Its content area, under the title (where an added tab's panel goes)."): GameRegion => ({
  name: "content",
  description: what,
  anchors: [
    { point: "TOPLEFT", x: left, y: -top },
    { point: "BOTTOMRIGHT", x: -right, y: bottom },
  ],
});

/** The usual place of a UI panel (the game's left slot). */
const LEFT_PANEL: Anchor = { point: "TOPLEFT", relativeTo: "UIParent", x: 16, y: -116 };
const CENTRE: Anchor = { point: "CENTER", relativeTo: "UIParent", x: 0, y: 0 };

/** A frame of the ButtonFrameTemplate kind (portrait, title, inset, tabs under it). */
function panel(name: string, description: string, extra: Partial<GameFrameSpec> & Pick<GameFrameSpec, "title">): GameFrameSpec {
  const tabs = extra.tabs ?? [];
  const regions: GameRegion[] = [close, extra.portrait === false ? titleNoPortrait : title, content(4, 60, 6, 26)];
  if (tabs.length) regions.push(below, lastTab);
  return {
    name,
    description,
    size: { w: 338, h: 424 },
    position: LEFT_PANEL,
    portrait: true,
    tabSystem: tabs.length ? "panelTemplates" : "none",
    tabs,
    tabGap: 3,
    regions,
    ...extra,
  };
}

export const GAME_FRAMES: Record<string, GameFrameSpec> = {
  AuctionHouseFrame: {
    name: "AuctionHouseFrame",
    description: "The auction house (Buy, Sell, Auctions). Made when it first opens.",
    addon: "Blizzard_AuctionHouseUI",
    size: { w: 800, h: 538 },
    title: "Auction House",
    position: LEFT_PANEL,
    portrait: true,
    tabSystem: "displayMode",
    tabs: ["Buy", "Sell", "Auctions"],
    tabTemplate: "AuctionHouseFrameDisplayModeTabTemplate",
    tabGap: 3,
    regions: [
      close,
      title,
      // where AH Broadcast puts its tab's panel
      content(0, 40, 4, 27, "Its content area under the title (where AH Broadcast puts its tab's panel: TOP -40, LEFT, BOTTOMRIGHT -4, 27)."),
      below,
      lastTab,
    ],
  },
  TradeFrame: panel("TradeFrame", "The trade window between two players.", {
    title: "Trade",
    uncertain: "Its size is a guess.",
  }),
  MerchantFrame: panel("MerchantFrame", "A vendor's window (Merchant, Buyback).", {
    title: "Merchant",
    size: { w: 336, h: 444 },
    tabs: ["Merchant", "Buyback"],
    tabTemplate: "PanelTabButtonTemplate",
    uncertain: "Its size and its tabs' template are guesses (MerchantFrameTab1, MerchantFrameTab2).",
  }),
  CharacterFrame: panel("CharacterFrame", "The character window (equipment, reputation, currency).", {
    title: "Character",
    tabs: ["Character", "Reputation", "Currency"],
    tabTemplate: "PanelTabButtonTemplate",
    uncertain: "Its tabs on Forever (is there a Currency tab?), their template and its size are guesses.",
  }),
  LootFrame: {
    name: "LootFrame",
    description: "The loot window (its size follows the loot).",
    size: { w: 230, h: 300 },
    title: "Items",
    position: CENTRE,
    portrait: false,
    tabSystem: "none",
    tabs: [],
    tabGap: 3,
    regions: [close, titleNoPortrait, content(6, 28, 6, 8)],
    uncertain: "The modern loot window sizes itself to the loot and opens at the mouse; this size is a guess.",
  },
  MailFrame: panel("MailFrame", "The mailbox (Inbox, Send Mail).", {
    title: "Inbox",
    tabs: ["Inbox", "Send Mail"],
    tabTemplate: "PanelTabButtonTemplate",
    uncertain: "Its size and its tabs' template are guesses (MailFrameTab1, MailFrameTab2).",
  }),
  BankFrame: panel("BankFrame", "The bank.", {
    title: "Bank",
    size: { w: 386, h: 415 },
    uncertain: "Its tabs and size on this client aren't known (the modern bank changed a lot); no tab system is assumed.",
  }),
  GossipFrame: panel("GossipFrame", "A character's talk window (gossip options).", {
    title: "Gossip",
    size: { w: 384, h: 512 },
    uncertain: "Its size is a guess.",
  }),
  QuestFrame: panel("QuestFrame", "A quest giver's window (details, progress, reward).", {
    title: "Quest",
    size: { w: 384, h: 512 },
    uncertain: "Its size is a guess.",
  }),
  FriendsFrame: panel("FriendsFrame", "The social window (Friends, Who, Raid).", {
    title: "Friends",
    tabs: ["Friends", "Who", "Raid"],
    tabTemplate: "PanelTabButtonTemplate",
    uncertain: "Its tabs on Forever (a Quick Join or Guild tab?) and their template are guesses.",
  }),
  PlayerSpellsFrame: {
    name: "PlayerSpellsFrame",
    description: "The spellbook and talents (Forever's talent window). Made when it first opens.",
    addon: "Blizzard_PlayerSpells",
    size: { w: 1000, h: 640 },
    title: "Spellbook",
    position: CENTRE,
    portrait: false,
    tabSystem: "tabSystem",
    tabs: ["Talents", "Spellbook"],
    tabGap: 3,
    regions: [close, titleNoPortrait, content(4, 24, 4, 4)],
    uncertain:
      "Its size and tabs are guesses; it switches tabs with the newer TabSystem, which a GameTab can't join yet. (PlayerTalentFrame, the older talent window, isn't used on Forever: an addon written for Forever uses PlayerSpellsFrame.)",
  },
  ProfessionsFrame: {
    name: "ProfessionsFrame",
    description: "The professions window (recipes and crafting). Made when it first opens.",
    addon: "Blizzard_Professions",
    size: { w: 942, h: 658 },
    title: "Professions",
    position: LEFT_PANEL,
    portrait: true,
    tabSystem: "tabSystem",
    tabs: ["Recipes"],
    tabGap: 3,
    regions: [close, title, content(4, 60, 4, 4)],
    uncertain: "Its size and tabs are guesses; it switches tabs with the newer TabSystem, which a GameTab can't join yet.",
  },
  SettingsPanel: {
    name: "SettingsPanel",
    description: "The game's options window (Options and AddOns).",
    size: { w: 920, h: 724 },
    title: "Options",
    position: CENTRE,
    portrait: false,
    tabSystem: "none",
    tabs: [],
    tabGap: 3,
    regions: [close, titleNoPortrait, content(18, 70, 18, 46)],
    uncertain:
      "Whether Blizzard_Settings is always loaded on this client, and its size, are guesses (its own Options/AddOns tabs aren't a tab system a GameTab can join).",
  },
};

export const GAME_FRAME_NAMES = Object.keys(GAME_FRAMES);

/** The catalog entry of a game frame, if the catalog knows it. */
export function gameFrameSpec(name: unknown): GameFrameSpec | undefined {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(GAME_FRAMES, name) ? GAME_FRAMES[name] : undefined;
}

/** Whether a GameTab can join a frame with this tab system. */
export function tabSystemTakesTabs(s: string | undefined): boolean {
  return s === "displayMode" || s === "panelTemplates";
}

// ---------------------------------------------------------------------------
// geometry

function fractions(p: Point): { fx: number; fy: number } {
  return { fx: p.endsWith("LEFT") ? 0 : p.endsWith("RIGHT") ? 1 : 0.5, fy: p.startsWith("TOP") ? 0 : p.startsWith("BOTTOM") ? 1 : 0.5 };
}

/**
 * One axis by the game's rules, from where each anchor puts a point (f: 0
 * the near edge, 1 the far edge, 0.5 the centre; v: the position). Both
 * edges set: they stretch it. One edge set: it and the size place it (a
 * centre point is ignored then, as in the game). Only a centre: the size
 * around it. Nothing: null. The last anchor on a point wins.
 */
export function solveAxis(cs: { f: number; v: number }[], size: number): { pos: number; size: number; stretched: boolean } | null {
  let lo: number | undefined, hi: number | undefined, mid: number | undefined;
  for (const c of cs) {
    if (c.f === 0) lo = c.v;
    else if (c.f === 1) hi = c.v;
    else mid = c.v;
  }
  if (lo !== undefined && hi !== undefined) return { pos: lo, size: Math.max(0, hi - lo), stretched: true };
  if (lo !== undefined) return { pos: lo, size, stretched: false };
  if (hi !== undefined) return { pos: hi - size, size, stretched: false };
  if (mid !== undefined) return { pos: mid - size / 2, size, stretched: false };
  return null;
}

/** A rectangle from anchors on one rectangle, by the game's rules. Offsets x right, y UP. */
export function rectFromAnchors(anchors: Anchor[], size: { w?: number; h?: number } | undefined, on: Rect): Rect {
  const hx: { f: number; v: number }[] = [];
  const vy: { f: number; v: number }[] = [];
  for (const a of anchors) {
    const rp = fractions(a.relativePoint ?? a.point);
    const p = fractions(a.point);
    hx.push({ f: p.fx, v: on.x + rp.fx * on.w + (a.x ?? 0) });
    vy.push({ f: p.fy, v: on.y + rp.fy * on.h - (a.y ?? 0) });
  }
  const w0 = size?.w ?? 0, h0 = size?.h ?? 0;
  const sx = solveAxis(hx, w0) ?? { pos: on.x + (on.w - w0) / 2, size: w0 };
  const sy = solveAxis(vy, h0) ?? { pos: on.y + (on.h - h0) / 2, size: h0 };
  return { x: sx.pos, y: sy.pos, w: sx.size, h: sy.size };
}

/** The game's own tabs under a frame at `r`, as drawn. */
export function gameTabRects(spec: GameFrameSpec | undefined, r: Rect): { title: string; rect: Rect }[] {
  const out: { title: string; rect: Rect }[] = [];
  if (!spec || !spec.tabs.length) return out;
  let x = r.x + GAME_TAB.firstX;
  const y = r.y + r.h - GAME_TAB.overlap;
  for (const t of spec.tabs) {
    const w = gameTabWidth(t);
    out.push({ title: t, rect: { x, y, w, h: GAME_TAB.h } });
    x += w + spec.tabGap;
  }
  return out;
}

/** Where the next tab after the game's own goes (its top left). */
export function afterGameTabs(spec: GameFrameSpec | undefined, r: Rect): { x: number; y: number } {
  const tabs = gameTabRects(spec, r);
  const last = tabs[tabs.length - 1];
  if (!last) return { x: r.x + GAME_TAB.firstX, y: r.y + r.h - GAME_TAB.overlap };
  return { x: last.rect.x + last.rect.w + (spec?.tabGap ?? 3), y: last.rect.y };
}

/** A region of a game frame at `r` (null: the frame has no such region). */
export function regionRect(spec: GameFrameSpec | undefined, region: string, r: Rect): Rect | null {
  const reg = spec?.regions.find((x) => x.name === region);
  if (!reg) return null;
  if (reg.key === "Tabs.#last") {
    const tabs = gameTabRects(spec, r);
    return tabs.length ? tabs[tabs.length - 1].rect : null;
  }
  return rectFromAnchors(reg.anchors, reg.size, r);
}

/** The area an added tab's panel fills: the "content" region, else the whole frame. */
export function contentRect(spec: GameFrameSpec | undefined, r: Rect): Rect {
  return regionRect(spec, "content", r) ?? r;
}
