// Money and items as the game shows them: copper as gold, silver and copper
// with the coin colours (or the coin icons), and item names in their
// quality's colour. The drawing, the sizes and the generated Lua (its
// FormatMoney helper does the same) all use these.

export const COIN_COLORS = { gold: "ffd100", silver: "c7c7cf", copper: "eda55f" } as const;
export const COIN_ICONS = {
  gold: "Interface\\MoneyFrame\\UI-GoldIcon",
  silver: "Interface\\MoneyFrame\\UI-SilverIcon",
  copper: "Interface\\MoneyFrame\\UI-CopperIcon",
} as const;

export interface MoneyStyle {
  /** "letters" (default): 12g 34s 56c with coloured letters; "icons": the coin icons. */
  coins?: "letters" | "icons";
  /** Leaves the small coins out (copper when there's gold, silver from 100 gold on), as AH Broadcast does. */
  short?: boolean;
}

/** Copper as the game's text (with |c colour or |T icon codes), e.g. "12|cffffd100g|r 5|cffc7c7cfs|r". */
export function formatMoney(copper: number, style: MoneyStyle = {}): string {
  if (!Number.isFinite(copper)) return "-";
  const neg = copper < 0;
  copper = Math.floor(Math.abs(copper) + 0.5);
  const g = Math.floor(copper / 10000), s = Math.floor(copper / 100) % 100, c = copper % 100;
  const coin = (k: keyof typeof COIN_COLORS) =>
    style.coins === "icons" ? `|T${COIN_ICONS[k]}:0:0:2:0|t` : `|cff${COIN_COLORS[k]}${k[0]}|r`;
  const parts: string[] = [];
  if (g > 0) parts.push(g + coin("gold"));
  if (s > 0 && !(style.short && g >= 100)) parts.push(s + coin("silver"));
  if ((c > 0 && !(style.short && g > 0)) || parts.length === 0) parts.push(c + coin("copper"));
  return (neg ? "-" : "") + parts.join(" ");
}

/** The item quality colours (0 poor to 7 heirloom), as the game's ITEM_QUALITY_COLORS. */
export const QUALITY_COLORS = ["#9d9d9d", "#ffffff", "#1eff00", "#0070dd", "#a335ee", "#ff8000", "#e6cc80", "#00ccff"];

export function qualityColor(q: unknown): string {
  const i = Math.floor(Number(q));
  return QUALITY_COLORS[Number.isFinite(i) && i >= 0 && i < QUALITY_COLORS.length ? i : 1];
}

/** An item row's fields from a sample text "Name;quality;value;icon" (all but the name optional). */
export interface ItemSample {
  name: string;
  quality: number;
  /** A number: copper, shown as money; else the text as it is. */
  value: string;
  icon: string;
}

export function parseItemSample(s: string): ItemSample {
  const [name = "", q = "1", value = "", icon = ""] = String(s).split(";");
  const quality = Number(q);
  return { name, quality: Number.isFinite(quality) ? quality : 1, value, icon };
}

/** A value shown in a money cell: a number is copper; any other text stays as it is. */
export function moneyText(v: string | number, style: MoneyStyle = {}): string {
  const n = typeof v === "number" ? v : v.trim() !== "" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) ? formatMoney(n, style) : String(v);
}
