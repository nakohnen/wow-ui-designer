// The small Lua functions a generated layout file carries: only the ones its
// widgets use go in, above Create. Lua 5.1, no globals.

export const HELPER_ORDER = [
  "Call", "AddPanel", "AddTooltip", "MakeMovable", "MakeDraggable", "MakeResizable", "CloseOnEscape",
  "MakeTextArea", "MakeSlider", "MakeStatusBar", "MakeTabs", "FormatMoney", "ShowItem", "MakeScrollList", "MakeTable", "MakeItemSlot", "MakeItemGrid", "MakeDropdown", "MakeStates",
  "WhenFrameExists", "GameObject", "MakeRegion", "MakeGrip", "AddGameTab",
] as const;
export type HelperName = (typeof HELPER_ORDER)[number];

/** Which helpers a helper needs. */
export const HELPER_NEEDS: Partial<Record<HelperName, HelperName[]>> = {
  MakeTextArea: ["AddPanel"],
  MakeTabs: ["Call"],
  MakeScrollList: ["Call", "AddPanel", "ShowItem", "FormatMoney"],
  MakeTable: ["Call", "AddPanel", "ShowItem", "FormatMoney"],
  MakeItemSlot: ["ShowItem"],
  MakeItemGrid: ["Call", "AddPanel", "MakeItemSlot"],
  MakeDropdown: ["Call", "AddPanel"],
  MakeRegion: ["GameObject"],
  MakeStates: ["FormatMoney"],
  MakeGrip: ["Call"],
  AddGameTab: ["Call", "GameObject"],
};

export const HELPERS: Record<HelperName, string> = {
  Call: `-- Calls the handler h[name](...) when the addon has one.
local function Call(h, name, ...)
  local fn = name and h[name]
  if fn then return fn(...) end
end`,

  AddPanel: `-- A plain panel behind a frame: a fill and a one-pixel edge.
local function AddPanel(frame, r, g, b, a, er, eg, eb, ea)
  local fill = frame:CreateTexture(nil, "BACKGROUND")
  fill:SetAllPoints(frame)
  fill:SetColorTexture(r, g, b, a)
  local sides = { { "TOPLEFT", "TOPRIGHT" }, { "BOTTOMLEFT", "BOTTOMRIGHT" }, { "TOPLEFT", "BOTTOMLEFT" }, { "TOPRIGHT", "BOTTOMRIGHT" } }
  for i, side in ipairs(sides) do
    local edge = frame:CreateTexture(nil, "BORDER")
    edge:SetColorTexture(er, eg, eb, ea)
    edge:SetPoint(side[1], frame, side[1], 0, 0)
    edge:SetPoint(side[2], frame, side[2], 0, 0)
    if i <= 2 then edge:SetHeight(1) else edge:SetWidth(1) end
  end
end`,

  AddTooltip: `-- A tooltip on mouse-over.
local function AddTooltip(frame, text)
  frame:HookScript("OnEnter", function(self)
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:SetText(text, 1, 1, 1, 1, true)
    GameTooltip:Show()
  end)
  frame:HookScript("OnLeave", function() GameTooltip:Hide() end)
end`,

  MakeMovable: `-- Dragging the title bar moves the window; when it lets go, the window's
-- own OnDragStop script runs (to keep its place, say).
local function MakeMovable(win)
  win:SetMovable(true)
  local bar = CreateFrame("Frame", nil, win)
  bar:SetPoint("TOPLEFT", win, "TOPLEFT", 4, -2)
  bar:SetPoint("TOPRIGHT", win, "TOPRIGHT", -28, -2)
  bar:SetHeight(20)
  bar:EnableMouse(true)
  bar:RegisterForDrag("LeftButton")
  bar:SetScript("OnDragStart", function() win:StartMoving() end)
  bar:SetScript("OnDragStop", function()
    win:StopMovingOrSizing()
    local fn = win:GetScript("OnDragStop")
    if fn then fn(win) end
  end)
  win.titleBar = bar
end`,

  MakeDraggable: `-- Dragging the frame moves it.
local function MakeDraggable(frame)
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  frame:HookScript("OnDragStart", function(self) self:StartMoving() end)
  frame:HookScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
end`,

  MakeResizable: `-- A grip at the bottom right resizes the window between its smallest and
-- largest sizes (0: as big as the screen).
local function MakeResizable(win, minW, minH, maxW, maxH)
  if maxW <= 0 then maxW = UIParent:GetWidth() end
  if maxH <= 0 then maxH = UIParent:GetHeight() end
  win:SetResizable(true)
  if win.SetResizeBounds then
    win:SetResizeBounds(minW, minH, maxW, maxH)
  elseif win.SetMinResize then
    win:SetMinResize(minW, minH)
    win:SetMaxResize(maxW, maxH)
  end
  local grip = CreateFrame("Button", nil, win)
  grip:SetSize(16, 16)
  grip:SetPoint("BOTTOMRIGHT", win, "BOTTOMRIGHT", -3, 3)
  grip:SetFrameLevel(win:GetFrameLevel() + 10)
  grip:SetNormalTexture("Interface\\\\ChatFrame\\\\UI-ChatIM-SizeGrabber-Up")
  grip:SetHighlightTexture("Interface\\\\ChatFrame\\\\UI-ChatIM-SizeGrabber-Highlight")
  grip:SetPushedTexture("Interface\\\\ChatFrame\\\\UI-ChatIM-SizeGrabber-Down")
  grip:SetScript("OnMouseDown", function(_, button)
    if button == "LeftButton" then win:StartSizing("BOTTOMRIGHT") end
  end)
  grip:SetScript("OnMouseUp", function() win:StopMovingOrSizing() end)
  win.resizeGrip = grip
end`,

  CloseOnEscape: `-- Escape closes the frame of this global name (the game hides the frames
-- named in UISpecialFrames).
local function CloseOnEscape(name)
  for _, known in ipairs(UISpecialFrames) do
    if known == name then return end
  end
  table.insert(UISpecialFrames, name)
end`,

  MakeTextArea: `-- A box of several lines: a panel holding a scroll frame holding the edit
-- box. Returns the edit box (its .box is the panel, placed like a widget).
local function MakeTextArea(parent, name)
  local box = CreateFrame("Frame", nil, parent)
  AddPanel(box, 0.04, 0.04, 0.04, 0.9, 0.36, 0.36, 0.36, 1)
  local scroll = CreateFrame("ScrollFrame", nil, box, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", box, "TOPLEFT", 6, -4)
  scroll:SetPoint("BOTTOMRIGHT", box, "BOTTOMRIGHT", -26, 4)
  local edit = CreateFrame("EditBox", name, scroll)
  edit:SetMultiLine(true)
  edit:SetAutoFocus(false)
  edit:SetWidth(100)
  scroll:SetScrollChild(edit)
  box:SetScript("OnSizeChanged", function(_, w) edit:SetWidth(math.max(1, (w or 0) - 32)) end)
  box:EnableMouse(true)
  box:SetScript("OnMouseDown", function() edit:SetFocus() end)
  edit:HookScript("OnEscapePressed", function(self) self:ClearFocus() end)
  edit.box, edit.scroll = box, scroll
  return edit
end`,

  MakeSlider: `-- A plain slider: a thin track and a thumb (no template, so it looks the
-- same in every client).
local function MakeSlider(s, orientation)
  s:SetOrientation(orientation)
  s:EnableMouse(true)
  local track = s:CreateTexture(nil, "BACKGROUND")
  track:SetColorTexture(0.04, 0.04, 0.04, 1)
  local thumb = s:CreateTexture(nil, "OVERLAY")
  thumb:SetColorTexture(0.85, 0.75, 0.5, 1)
  if orientation == "VERTICAL" then
    track:SetWidth(6)
    track:SetPoint("TOP", s, "TOP", 0, 0)
    track:SetPoint("BOTTOM", s, "BOTTOM", 0, 0)
    thumb:SetSize(16, 10)
  else
    track:SetHeight(6)
    track:SetPoint("LEFT", s, "LEFT", 0, 0)
    track:SetPoint("RIGHT", s, "RIGHT", 0, 0)
    thumb:SetSize(10, 16)
  end
  s:SetThumbTexture(thumb)
  if s.SetObeyStepOnDrag then s:SetObeyStepOnDrag(true) end
end`,

  MakeStatusBar: `-- A bar on a dark background, with a text over it (bar.text).
local function MakeStatusBar(bar, r, g, b, a)
  bar:SetStatusBarTexture("Interface\\\\TargetingFrame\\\\UI-StatusBar")
  bar:SetStatusBarColor(r, g, b, a)
  local bg = bar:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints(bar)
  bg:SetColorTexture(0, 0, 0, 0.55)
  bar.text = bar:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  bar.text:SetPoint("CENTER", bar, "CENTER", 0, 0)
end`,

  MakeTabs: `-- Tab buttons along the top of \`tabs\`: tab i shows tabs.pages[i] and hides
-- the other pages. tabs:Select(i) switches and calls the handler
-- onSelected(tabs, i, page). rowH: the height of the row of tabs.
local function MakeTabs(tabs, titles, rowH, h, onSelected)
  tabs.buttons, tabs.pages = {}, {}
  local x = 4
  for i, title in ipairs(titles) do
    local ok, b = pcall(CreateFrame, "Button", nil, tabs, "PanelTopTabButtonTemplate")
    if ok and b then
      b.isTab = true
      b:SetText(title)
      if PanelTemplates_TabResize then pcall(PanelTemplates_TabResize, b, 15, nil, 60) end
    else
      b = CreateFrame("Button", nil, tabs, "UIPanelButtonTemplate")
      b:SetSize(90, 22)
      b:SetText(title)
    end
    b:SetPoint("BOTTOMLEFT", tabs, "TOPLEFT", x, -rowH)
    x = x + math.max(40, b:GetWidth() or 0) + 2
    b:SetScript("OnClick", function() tabs:Select(i) end)
    tabs.buttons[i] = b
  end

  function tabs:Select(i)
    self.selected = i
    for j, page in ipairs(self.pages) do page:SetShown(j == i) end
    for j, b in ipairs(self.buttons) do
      local on = j == i
      if b.isTab then
        local fn = on and PanelTemplates_SelectTab or PanelTemplates_DeselectTab
        if fn then pcall(fn, b) end
      elseif on then
        b:LockHighlight()
      else
        b:UnlockHighlight()
      end
    end
    Call(h, onSelected, self, i, self.pages[i])
  end
end`,

  FormatMoney: `-- Copper as the game shows money: "12g 34s 56c" with the coin colours, or
-- with the coin icons; short leaves the small coins out (copper when there
-- is gold, silver from 100 gold on).
local COIN_LETTERS = { "|cffffd100g|r", "|cffc7c7cfs|r", "|cffeda55fc|r" }
local COIN_ICONS = { "|TInterface\\\\MoneyFrame\\\\UI-GoldIcon:0:0:2:0|t", "|TInterface\\\\MoneyFrame\\\\UI-SilverIcon:0:0:2:0|t", "|TInterface\\\\MoneyFrame\\\\UI-CopperIcon:0:0:2:0|t" }
local function FormatMoney(copper, icons, short)
  copper = tonumber(copper)
  if not copper then return "-" end
  local sign = copper < 0 and "-" or ""
  copper = math.floor(math.abs(copper) + 0.5)
  local g, s, c = math.floor(copper / 10000), math.floor(copper / 100) % 100, copper % 100
  local coin = icons and COIN_ICONS or COIN_LETTERS
  local parts = {}
  if g > 0 then parts[#parts + 1] = g .. coin[1] end
  if s > 0 and not (short and g >= 100) then parts[#parts + 1] = s .. coin[2] end
  if (c > 0 and not (short and g > 0)) or #parts == 0 then parts[#parts + 1] = c .. coin[3] end
  return sign .. table.concat(parts, " ")
end`,

  ShowItem: `-- Shows an item on an icon texture and a name in its quality's colour.
-- item: { icon =, name =, quality = }, an item id (when the game knows it),
-- or a plain name.
local QUALITY = { [0] = { 0.62, 0.62, 0.62 }, { 1, 1, 1 }, { 0.12, 1, 0 }, { 0, 0.44, 0.87 }, { 0.64, 0.21, 0.93 }, { 1, 0.5, 0 }, { 0.9, 0.8, 0.5 }, { 0, 0.8, 1 } }
local function QualityColor(q)
  q = tonumber(q)
  if q and C_Item and C_Item.GetItemQualityColor then
    local r, g, b = C_Item.GetItemQualityColor(q)
    if r then return r, g, b end
  end
  local c = QUALITY[q or 1] or QUALITY[1]
  return c[1], c[2], c[3]
end
local function ShowItem(icon, name, item)
  local tex, text, q
  if type(item) == "table" then
    tex, text, q = item.icon, item.name, item.quality
  elseif type(item) == "number" and GetItemInfo then
    local n, _, quality, _, _, _, _, _, _, t = GetItemInfo(item)
    tex, text, q = t, n, quality
  elseif item ~= nil then
    text = tostring(item)
  end
  icon:SetTexture(tex or "Interface\\\\Icons\\\\INV_Misc_QuestionMark")
  icon:SetShown(item ~= nil)
  name:SetText(text or "")
  name:SetTextColor(QualityColor(q or 1))
end`,

  MakeScrollList: `-- A list drawn on a fixed set of rows (as many as fit its height), moved
-- by the mouse wheel and a scroll bar. list:SetData(items) shows a list;
-- each row's row.text shows its item (or item.text) or, with item rows,
-- row.icon, row.name (in the item quality's colour) and row.value (a number:
-- copper) from { icon =, name =, quality =, value = }. The handler
-- onUpdate(list, row, item, index) can fill it further; onClick(list, row,
-- item, index, button) when a row is clicked.
local function MakeScrollList(list, rowHeight, font, opts, h, onUpdate, onClick)
  list.data, list.offset, list.rows, list.visible = {}, 0, {}, 0
  if opts.backdrop then AddPanel(list, 0, 0, 0, 0.45, 0.23, 0.23, 0.23, 1) end

  -- the scroll bar: a plain slider, 0 (top) to the last offset
  local bar = CreateFrame("Slider", nil, list)
  bar:SetOrientation("VERTICAL")
  bar:EnableMouse(true)
  bar:SetWidth(10)
  bar:SetPoint("TOPRIGHT", list, "TOPRIGHT", 0, 0)
  bar:SetPoint("BOTTOMRIGHT", list, "BOTTOMRIGHT", 0, 0)
  local track = bar:CreateTexture(nil, "BACKGROUND")
  track:SetAllPoints(bar)
  track:SetColorTexture(0, 0, 0, 0.35)
  local thumb = bar:CreateTexture(nil, "OVERLAY")
  thumb:SetColorTexture(0.6, 0.49, 0.24, 0.9)
  thumb:SetSize(8, 24)
  bar:SetThumbTexture(thumb)
  bar:SetMinMaxValues(0, 0)
  bar:SetValueStep(1)
  bar:SetValue(0)
  bar:SetScript("OnValueChanged", function(_, value)
    if not list.settingBar then list:SetOffset(math.floor(value + 0.5)) end
  end)
  bar:Hide()
  list.scrollBar = bar

  local function Wheel(_, delta) list:SetOffset(list.offset - delta * 3) end
  list:EnableMouseWheel(true)
  list:SetScript("OnMouseWheel", Wheel)

  -- the text shown when there are no items
  if opts.emptyText and opts.emptyText ~= "" then
    list.empty = list:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
    list.empty:SetPoint("TOPLEFT", list, "TOPLEFT", 6, -6)
    list.empty:SetPoint("RIGHT", list, "RIGHT", -(opts.barRoom + 6), 0)
    list.empty:SetJustifyH("LEFT")
    list.empty:SetText(opts.emptyText)
  end

  local iconSize = math.max(0, math.min(rowHeight - 2, 16))
  local function MakeRow(i)
    local row = CreateFrame("Button", nil, list)
    row:SetHeight(rowHeight)
    row:SetPoint("TOPLEFT", list, "TOPLEFT", 0, -(i - 1) * rowHeight)
    row:SetPoint("TOPRIGHT", list, "TOPRIGHT", -opts.barRoom, -(i - 1) * rowHeight)
    row:RegisterForClicks("LeftButtonUp", "RightButtonUp")
    if opts.stripes and i % 2 == 0 then
      local stripe = row:CreateTexture(nil, "BACKGROUND")
      stripe:SetAllPoints(row)
      stripe:SetColorTexture(1, 1, 1, 0.04)
    end
    row.mark = row:CreateTexture(nil, "BORDER")
    row.mark:SetAllPoints(row)
    row.mark:SetColorTexture(1, 0.82, 0, 0.16)
    row.mark:Hide()
    local light = row:CreateTexture(nil, "HIGHLIGHT")
    light:SetAllPoints(row)
    light:SetColorTexture(1, 1, 1, 0.08)
    if opts.items then
      row.icon = row:CreateTexture(nil, "ARTWORK")
      row.icon:SetSize(iconSize, iconSize)
      row.icon:SetPoint("LEFT", row, "LEFT", 4, 0)
      row.value = row:CreateFontString(nil, "OVERLAY", font)
      row.value:SetPoint("RIGHT", row, "RIGHT", -4, 0)
      row.value:SetJustifyH("RIGHT")
      row.name = row:CreateFontString(nil, "OVERLAY", font)
      row.name:SetPoint("LEFT", row.icon, "RIGHT", 4, 0)
      row.name:SetPoint("RIGHT", row.value, "LEFT", -4, 0)
      row.name:SetJustifyH("LEFT")
      row.name:SetWordWrap(false)
      row.text = row.name
    else
      row.text = row:CreateFontString(nil, "OVERLAY", font)
      row.text:SetPoint("LEFT", row, "LEFT", 4, 0)
      row.text:SetPoint("RIGHT", row, "RIGHT", -4, 0)
      row.text:SetJustifyH("LEFT")
      row.text:SetWordWrap(false)
    end
    row:EnableMouseWheel(true)
    row:SetScript("OnMouseWheel", Wheel)
    row:SetScript("OnClick", function(self, button)
      if not self.index then return end
      if opts.selectable then
        list.selected = self.index
        list:Refresh()
      end
      Call(h, onClick, list, self, list.data[self.index], self.index, button)
    end)
    row:Hide()
    return row
  end

  -- As many rows as fit (more are made when it grows), then redrawn.
  function list:Layout()
    self.visible = math.max(0, math.floor((self:GetHeight() or 0) / rowHeight))
    for i = #self.rows + 1, self.visible do self.rows[i] = MakeRow(i) end
    self:Refresh()
  end

  -- Shows a new list of items (kept, not copied).
  function list:SetData(items)
    self.data = items or {}
    self.selected = nil
    self:Refresh()
  end

  -- Scrolls so that item n + 1 is the top row.
  function list:SetOffset(n)
    n = math.max(0, math.min(math.floor(n), #self.data - self.visible))
    if n ~= self.offset then
      self.offset = n
      self:Refresh()
    end
  end

  -- Fills the rows from the items at the offset; the rest hide.
  function list:Refresh()
    local last = math.max(0, #self.data - self.visible)
    if self.offset > last then self.offset = last end
    for i, row in ipairs(self.rows) do
      local index = self.offset + i
      local item = i <= self.visible and self.data[index] or nil
      if item ~= nil then
        row.index = index
        if opts.items then
          ShowItem(row.icon, row.name, item)
          local v = type(item) == "table" and item.value or nil
          row.value:SetText(type(v) == "number" and FormatMoney(v, false, true) or tostring(v or ""))
        else
          row.text:SetText(type(item) == "table" and tostring(item.text or "") or tostring(item))
        end
        row.mark:SetShown(opts.selectable and self.selected == index)
        Call(h, onUpdate, self, row, item, index)
        row:Show()
      else
        row.index = nil
        row:Hide()
      end
    end
    if self.empty then self.empty:SetShown(#self.data == 0) end
    self.settingBar = true
    bar:SetMinMaxValues(0, last)
    bar:SetValue(self.offset)
    self.settingBar = false
    bar:SetShown(last > 0)
  end

  list:SetScript("OnSizeChanged", function(self) self:Layout() end)
  list:Layout()
end`,

  MakeTable: `-- A list with column headings, on a fixed set of rows (as many as fit under
-- the headings) and a scroll bar beside them. columns: { { key =, title =,
-- width = (0: share the rest), justify =, kind = "text" | "icon" | "money" |
-- "item", sortable =, minWidth = }, ... }; opts.fit "first" fits them as AH
-- Broadcast's tables (the first column gives up width down to its minWidth,
-- then all shrink alike), again whenever the table is resized. t:SetData(items) shows a list: each item's
-- cells by column key (item.cells[key], else item[key]). A heading click
-- sorts by its column (again: the other way): the table sorts itself when
-- opts.sortsItself, and calls on.sort(t, key, descending) either way.
-- on.update(t, row, item, index) fills a row further (row.cells[key]: a
-- FontString; an icon column's is a texture; an item's has .icon and .name),
-- on.click(t, row, item, index, button), on.enter(t, row, item, index) for
-- a tooltip (leaving the row hides GameTooltip).
local ARROW_UP = "|TInterface\\\\Buttons\\\\Arrow-Up-Up:12:12:0:-2|t"
local ARROW_DOWN = "|TInterface\\\\Buttons\\\\Arrow-Down-Up:12:12:0:2|t"
local function MakeTable(t, columns, opts, h, on)
  local rh, hh, PAD, BAR, ROOM = opts.rowHeight, opts.headerHeight, 4, 10, opts.barRoom
  local iconSize = math.max(0, math.min(rh - 2, 16))
  t.columns, t.data, t.view, t.offset, t.rows, t.visible, t.heads = columns, {}, {}, 0, {}, 0, {}
  for _, col in ipairs(columns) do col.x, col.w = 0, 0 end
  if opts.backdrop then AddPanel(t, 0, 0, 0, 0.45, 0.23, 0.23, 0.23, 1) end

  -- the scroll bar beside the rows: a plain slider, 0 (top) to the last offset
  local bar = CreateFrame("Slider", nil, t)
  bar:SetOrientation("VERTICAL")
  bar:EnableMouse(true)
  bar:SetWidth(BAR)
  bar:SetPoint("TOPRIGHT", t, "TOPRIGHT", 0, -hh)
  bar:SetPoint("BOTTOMRIGHT", t, "BOTTOMRIGHT", 0, 0)
  local track = bar:CreateTexture(nil, "BACKGROUND")
  track:SetAllPoints(bar)
  track:SetColorTexture(0, 0, 0, 0.35)
  local thumb = bar:CreateTexture(nil, "OVERLAY")
  thumb:SetColorTexture(0.6, 0.49, 0.24, 0.9)
  thumb:SetSize(BAR - 2, 24)
  bar:SetThumbTexture(thumb)
  bar:SetMinMaxValues(0, 0)
  bar:SetValueStep(1)
  bar:SetValue(0)
  bar:SetScript("OnValueChanged", function(_, value)
    if not t.settingBar then t:SetOffset(math.floor(value + 0.5)) end
  end)
  bar:Hide()
  t.scrollBar = bar

  local function Wheel(_, delta) t:SetOffset(t.offset - delta * 3) end
  t:EnableMouseWheel(true)
  t:SetScript("OnMouseWheel", Wheel)

  -- the headings: buttons over the columns, and a line under them
  if hh > 0 then
    for i, col in ipairs(columns) do
      local b = CreateFrame("Button", nil, t)
      b:SetHeight(hh)
      b.text = b:CreateFontString(nil, "OVERLAY", opts.headerFont)
      b.text:SetPoint("LEFT", b, "LEFT", PAD, 0)
      b.text:SetPoint("RIGHT", b, "RIGHT", -PAD, 0)
      b.text:SetJustifyH(col.justify)
      b.text:SetWordWrap(false)
      b.text:SetText(col.title)
      if opts.sortable and col.sortable then
        local light = b:CreateTexture(nil, "HIGHLIGHT")
        light:SetAllPoints(b)
        light:SetColorTexture(1, 1, 1, 0.06)
        b:SetScript("OnClick", function()
          t:SetSort(col.key, t.sortKey == col.key and not t.sortDown, true)
        end)
      end
      t.heads[i] = b
    end
    local line = t:CreateTexture(nil, "ARTWORK")
    line:SetColorTexture(0.6, 0.49, 0.24, 0.45)
    line:SetHeight(1)
    line:SetPoint("TOPLEFT", t, "TOPLEFT", 0, -hh + 1)
    line:SetPoint("TOPRIGHT", t, "TOPRIGHT", -ROOM, -hh + 1)
  end

  t.empty = t:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  t.empty:SetPoint("TOPLEFT", t, "TOPLEFT", 6, -hh - 6)
  t.empty:SetPoint("RIGHT", t, "RIGHT", -(ROOM + 6), 0)
  t.empty:SetJustifyH("LEFT")
  t.empty:SetText(opts.emptyText or "")

  -- Puts a row's cells where the columns are.
  local function PlaceCells(row)
    for _, col in ipairs(columns) do
      local cell = row.cells[col.key]
      if col.kind == "icon" then
        local x = col.justify == "CENTER" and col.x + (col.w - iconSize) / 2 or col.justify == "RIGHT" and col.x + col.w - PAD - iconSize or col.x + PAD
        cell:ClearAllPoints()
        cell:SetPoint("LEFT", row, "LEFT", x, 0)
      elseif col.kind == "item" then
        cell.icon:ClearAllPoints()
        cell.icon:SetPoint("LEFT", row, "LEFT", col.x + PAD, 0)
        cell.name:ClearAllPoints()
        cell.name:SetPoint("LEFT", row, "LEFT", col.x + PAD + iconSize + 4, 0)
        cell.name:SetWidth(math.max(1, col.w - PAD * 2 - iconSize - 4))
      else
        cell:ClearAllPoints()
        cell:SetPoint("LEFT", row, "LEFT", col.x + PAD, 0)
        cell:SetWidth(math.max(1, col.w - PAD * 2))
      end
    end
  end

  local function MakeRow(i)
    local row = CreateFrame("Button", nil, t)
    row:SetHeight(rh)
    row:SetPoint("TOPLEFT", t, "TOPLEFT", 0, -hh - (i - 1) * rh)
    row:SetPoint("TOPRIGHT", t, "TOPRIGHT", -ROOM, -hh - (i - 1) * rh)
    row:RegisterForClicks("LeftButtonUp", "RightButtonUp")
    if opts.stripes and i % 2 == 0 then
      local stripe = row:CreateTexture(nil, "BACKGROUND")
      stripe:SetAllPoints(row)
      stripe:SetColorTexture(1, 1, 1, 0.04)
    end
    row.mark = row:CreateTexture(nil, "BORDER")
    row.mark:SetAllPoints(row)
    row.mark:SetColorTexture(1, 0.82, 0, 0.16)
    row.mark:Hide()
    local light = row:CreateTexture(nil, "HIGHLIGHT")
    light:SetAllPoints(row)
    light:SetColorTexture(1, 1, 1, 0.08)
    row.cells = {}
    for _, col in ipairs(columns) do
      if col.kind == "icon" then
        local tex = row:CreateTexture(nil, "ARTWORK")
        tex:SetSize(iconSize, iconSize)
        row.cells[col.key] = tex
      elseif col.kind == "item" then
        local cell = {}
        cell.icon = row:CreateTexture(nil, "ARTWORK")
        cell.icon:SetSize(iconSize, iconSize)
        cell.name = row:CreateFontString(nil, "OVERLAY", opts.font)
        cell.name:SetJustifyH(col.justify)
        cell.name:SetWordWrap(false)
        row.cells[col.key] = cell
      else
        local fs = row:CreateFontString(nil, "OVERLAY", opts.font)
        fs:SetJustifyH(col.justify)
        fs:SetWordWrap(false)
        row.cells[col.key] = fs
      end
    end
    PlaceCells(row)
    row:EnableMouseWheel(true)
    row:SetScript("OnMouseWheel", Wheel)
    row:SetScript("OnClick", function(self, button)
      if not self.index then return end
      if opts.selectable then
        t.selected = self.item
        t:Refresh()
      end
      Call(h, on.click, t, self, self.item, self.index, button)
    end)
    if on.enter then
      row:SetScript("OnEnter", function(self)
        if self.index then Call(h, on.enter, t, self, self.item, self.index) end
      end)
      row:SetScript("OnLeave", function() GameTooltip:Hide() end)
    end
    row:Hide()
    return row
  end

  -- The columns' widths for a row inner wide. share: fixed ones their
  -- width, the others share the rest. first: the first takes what the others
  -- leave, down to its minWidth (default half its width), then all shrink
  -- alike (to 30% at most).
  local function Widths(inner)
    local widths = {}
    if opts.fit == "first" and #columns > 0 then
      local function own(c) return c.width > 0 and c.width or c.minWidth end
      local rest = 0
      for i = 2, #columns do rest = rest + own(columns[i]) end
      local first = columns[1]
      local min = first.minWidth > 0 and first.minWidth or first.width / 2
      if inner >= rest + min then
        widths[1] = inner - rest
        for i = 2, #columns do widths[i] = own(columns[i]) end
      else
        local scale = rest + min > 0 and math.max(0.3, inner / (rest + min)) or 1
        widths[1] = math.floor(min * scale)
        for i = 2, #columns do widths[i] = math.floor(own(columns[i]) * scale) end
      end
      return widths
    end
    local fixed, flex = 0, 0
    for _, col in ipairs(columns) do
      if col.width > 0 then fixed = fixed + col.width else flex = flex + 1 end
    end
    local flexW = flex > 0 and math.max(0, (inner - fixed) / flex) or 0
    for i, col in ipairs(columns) do widths[i] = col.width > 0 and col.width or flexW end
    return widths
  end

  -- Where the columns go, for the table's width now.
  function t:PlaceColumns()
    local inner = math.max(0, (self:GetWidth() or 0) - ROOM)
    local widths = Widths(inner)
    local x = 0
    for i, col in ipairs(columns) do
      col.x, col.w = x, widths[i]
      x = x + col.w
      local b = self.heads[i]
      if b then
        b:ClearAllPoints()
        b:SetPoint("TOPLEFT", self, "TOPLEFT", col.x, 0)
        b:SetWidth(math.max(1, col.w))
      end
    end
    for _, row in ipairs(self.rows) do PlaceCells(row) end
  end

  -- As many rows as fit (more are made when it grows), then redrawn.
  function t:Layout()
    if self.laying then return end
    self.laying = true
    self:PlaceColumns()
    self.visible = math.max(0, math.floor(((self:GetHeight() or 0) - hh) / rh + 0.000001))
    for i = #self.rows + 1, self.visible do self.rows[i] = MakeRow(i) end
    self:Refresh()
    self.laying = false
  end

  local function Cell(item, key)
    if type(item) ~= "table" then return item end
    local v = item.cells and item.cells[key]
    if v == nil then v = item[key] end
    return v
  end

  -- What a cell sorts by: numbers as numbers, items by name, the rest as text.
  local function SortValue(item, col)
    local v = Cell(item, col.key)
    if col.kind == "item" and type(v) == "table" then v = v.name end
    return v
  end

  -- The items in the order shown.
  function t:Sort()
    local view = {}
    for i, item in ipairs(self.data) do view[i] = item end
    local col
    for _, c in ipairs(columns) do if c.key == self.sortKey then col = c end end
    if col and opts.sortsItself then
      local at = {}
      for i, item in ipairs(view) do at[item] = i end
      local down = self.sortDown
      table.sort(view, function(a, b)
        local x, y = SortValue(a, col), SortValue(b, col)
        if x == y or x == nil or y == nil then
          if x == nil and y ~= nil then return false end
          if y == nil and x ~= nil then return true end
          return at[a] < at[b]
        end
        if type(x) ~= "number" or type(y) ~= "number" then x, y = tostring(x), tostring(y) end
        if down then return x > y end
        return x < y
      end)
    end
    self.view = view
  end

  -- Shows a new list of items (kept, not copied; sorted when it sorts itself).
  function t:SetData(items)
    self.data = items or {}
    self:Sort()
    self:Refresh()
  end

  function t:GetData() return self.data end
  function t:GetSort() return self.sortKey, self.sortDown end
  function t:GetSelected() return self.selected end

  -- Sorts by a column (nil: as given); the heading shows an arrow.
  function t:SetSort(key, descending, clicked)
    self.sortKey, self.sortDown = key, descending and true or false
    for i, col in ipairs(columns) do
      local b = self.heads[i]
      if b then
        local arrow = (col.key == key and col.title ~= "") and (" " .. (self.sortDown and ARROW_DOWN or ARROW_UP)) or ""
        b.text:SetText(col.title .. arrow)
      end
    end
    self:Sort()
    self:Refresh()
    if clicked then Call(h, on.sort, self, key, self.sortDown) end
  end

  -- Scrolls so that item n + 1 is the top row.
  function t:SetOffset(n)
    n = math.max(0, math.min(math.floor(n), #self.view - self.visible))
    if n ~= self.offset then
      self.offset = n
      self:Refresh()
    end
  end

  -- Fills the rows from the items at the offset; the rest hide.
  function t:Refresh()
    local last = math.max(0, #self.view - self.visible)
    if self.offset > last then self.offset = last end
    for i, row in ipairs(self.rows) do
      local index = self.offset + i
      local item = i <= self.visible and self.view[index] or nil
      if item ~= nil then
        row.index, row.item = index, item
        for _, col in ipairs(columns) do
          local v, cell = Cell(item, col.key), row.cells[col.key]
          if col.kind == "icon" then
            cell:SetTexture(v)
            cell:SetShown(v ~= nil)
          elseif col.kind == "item" then
            ShowItem(cell.icon, cell.name, v)
          elseif col.kind == "money" then
            cell:SetText(type(v) == "number" and FormatMoney(v) or tostring(v or ""))
          else
            cell:SetText(v ~= nil and tostring(v) or "")
          end
        end
        row.mark:SetShown(opts.selectable and self.selected ~= nil and self.selected == item)
        Call(h, on.update, self, row, item, index)
        row:Show()
      else
        row.index, row.item = nil, nil
        row:Hide()
      end
    end
    self.empty:SetShown(#self.data == 0)
    self.settingBar = true
    bar:SetMinMaxValues(0, last)
    bar:SetValue(self.offset)
    self.settingBar = false
    bar:SetShown(last > 0)
  end

  t:SetScript("OnSizeChanged", function(self) self:Layout() end)
  t:Layout()
  if opts.sortKey and opts.sortKey ~= "" then t:SetSort(opts.sortKey, opts.sortDown) end
end`,

  MakeItemSlot: `-- An item button as the game's bags show it: b.empty (the empty slot's
-- texture), b.icon, b.border (the quality's colour, uncommon and better),
-- b.count (bottom right), b.note (top left), b.mark (lit when selected).
-- b:SetItem(item, count, quality): an item id (its icon from the game), an
-- icon (path or file id) or { id =, icon =, link =, count =, quality = };
-- nil empties it. b:Clear(), b:SetNote(text), b:SetSelected(on),
-- b:SetEmptyTexture(path), b:GetItem(). Marks: b:SetGhost(on) (the icon
-- desaturated and faded: b.ghost), b:SetArrow(text, dir) (b.arrow, a small
-- arrow at the top right pointing RIGHT or LEFT, b.arrowText left of it;
-- nil or false hides it, true shows it without a text), b:SetPulse(on)
-- (b.pulse, a yellow border whose alpha pulses: b.pulseAnim).
local SLOT_QUESTION = "Interface\\\\Icons\\\\INV_Misc_QuestionMark"
local function ItemIcon(id)
  local icon
  if C_Item and C_Item.GetItemIconByID then icon = C_Item.GetItemIconByID(id) end
  if not icon and GetItemIcon then icon = GetItemIcon(id) end
  if not icon and GetItemInfo then icon = select(10, GetItemInfo(id)) end
  return icon or SLOT_QUESTION
end
local function ItemQuality(id)
  if C_Item and C_Item.GetItemQualityByID then
    local q = C_Item.GetItemQualityByID(id)
    if q then return q end
  end
  if GetItemInfo then return (select(3, GetItemInfo(id))) end
end
local function MakeItemSlot(b, opts)
  b.empty = b:CreateTexture(nil, "BACKGROUND")
  b.empty:SetAllPoints(b)
  b.empty:SetTexture(opts.emptyTexture)
  b.icon = b:CreateTexture(nil, "BORDER")
  b.icon:SetAllPoints(b)
  b.icon:Hide()
  b.border = b:CreateTexture(nil, "ARTWORK")
  b.border:SetAllPoints(b)
  b.border:SetTexture("Interface\\\\Common\\\\WhiteIconFrame")
  b.border:Hide()
  b.mark = b:CreateTexture(nil, "OVERLAY")
  b.mark:SetAllPoints(b)
  b.mark:SetTexture("Interface\\\\Buttons\\\\CheckButtonHilight")
  b.mark:SetBlendMode("ADD")
  b.mark:Hide()
  b.pulse = b:CreateTexture(nil, "OVERLAY")
  b.pulse:SetAllPoints(b)
  b.pulse:SetTexture("Interface\\Common\\WhiteIconFrame")
  b.pulse:SetVertexColor(1, 0.82, 0)
  b.pulse:Hide()
  b.pulseAnim = b.pulse:CreateAnimationGroup()
  b.pulseAnim:SetLooping("BOUNCE")
  local fade = b.pulseAnim:CreateAnimation("Alpha")
  fade:SetFromAlpha(1)
  fade:SetToAlpha(0.15)
  fade:SetDuration(0.55)
  b.arrow = b:CreateTexture(nil, "OVERLAY")
  b.arrow:SetPoint("TOPRIGHT", b, "TOPRIGHT", 0, 0)
  b.arrow:SetSize(14, 14)
  b.arrow:SetTexture("Interface\\ChatFrame\\ChatFrameExpandArrow")
  b.arrow:Hide()
  b.arrowText = b:CreateFontString(nil, "OVERLAY", opts.noteFont or opts.countFont)
  b.arrowText:SetPoint("RIGHT", b.arrow, "LEFT", 1, 0)
  b.arrowText:SetJustifyH("RIGHT")
  b.arrowText:SetTextColor(1, 0.82, 0)
  b.arrowText:Hide()
  b.count = b:CreateFontString(nil, "OVERLAY", opts.countFont)
  b.count:SetPoint("BOTTOMRIGHT", b, "BOTTOMRIGHT", -2, 2)
  b.count:SetJustifyH("RIGHT")
  b.note = b:CreateFontString(nil, "OVERLAY", opts.noteFont or opts.countFont)
  b.note:SetPoint("TOPLEFT", b, "TOPLEFT", 2, -2)
  b.note:SetJustifyH("LEFT")
  b:SetHighlightTexture("Interface\\\\Buttons\\\\ButtonHilight-Square", "ADD")
  b:SetPushedTexture("Interface\\\\Buttons\\\\UI-Quickslot-Depress")
  b:RegisterForClicks("LeftButtonUp", "RightButtonUp")
  b:RegisterForDrag("LeftButton")

  function b:SetItem(item, count, quality)
    self.item = item
    local icon, id
    if type(item) == "table" then
      id, icon = tonumber(item.id), item.icon
      if count == nil then count = item.count end
      if quality == nil then quality = item.quality end
    elseif type(item) == "number" then
      id = item
    elseif item ~= nil then
      icon = item
    end
    if id and not icon then icon = ItemIcon(id) end
    if id and quality == nil then quality = ItemQuality(id) end
    self.empty:SetShown(item == nil)
    self.icon:SetTexture(icon or SLOT_QUESTION)
    self.icon:SetShown(item ~= nil)
    count = tonumber(count)
    self.count:SetText(count and count > 1 and tostring(count) or "")
    quality = tonumber(quality)
    if item ~= nil and opts.border and quality and quality >= 2 then
      self.border:SetVertexColor(QualityColor(quality))
      self.border:Show()
    else
      self.border:Hide()
    end
  end
  function b:Clear() self:SetItem(nil) end
  function b:GetItem() return self.item end
  function b:SetNote(text) self.note:SetText(text or "") end
  function b:SetSelected(on)
    self.selected = on and true or false
    self.mark:SetShown(self.selected)
  end
  function b:SetEmptyTexture(path) self.empty:SetTexture(path) end
  function b:SetGhost(on)
    self.ghost = on and true or false
    self.icon:SetDesaturated(self.ghost)
    self.icon:SetAlpha(self.ghost and 0.4 or 1)
    self.border:SetAlpha(self.ghost and 0.4 or 1)
    self.count:SetAlpha(self.ghost and 0.8 or 1)
  end
  function b:SetArrow(text, dir)
    local on = text ~= nil and text ~= false
    self.arrowDir = on and (dir == "LEFT" and "LEFT" or "RIGHT") or nil
    if on then
      local size = math.max(8, math.floor((self:GetWidth() or 37) * 0.38))
      self.arrow:SetSize(size, size)
      if self.arrowDir == "LEFT" then self.arrow:SetTexCoord(1, 0, 0, 1) else self.arrow:SetTexCoord(0, 1, 0, 1) end
    end
    self.arrow:SetShown(on)
    self.arrowText:SetText((on and text ~= true) and tostring(text) or "")
    self.arrowText:SetShown(on)
  end
  function b:SetPulse(on)
    on = on and true or false
    if on == (self.pulsing or false) then return end
    self.pulsing = on
    self.pulse:SetShown(on)
    if on then self.pulseAnim:Play() else self.pulseAnim:Stop() end
  end
  b:SetItem(nil)
  b:SetGhost(false)
  b:SetArrow(nil)
end`,

  MakeItemGrid: `-- A bag: a grid of item slots (MakeItemSlot) of opts.slotSize, opts.spacing
-- apart, as many columns as fit its width (less opts.barRoom for the scroll
-- bar beside them) and rows as fit its height; the wheel and the bar scroll
-- it by rows. g:SetData(items, empty) shows the items (each as SetItem takes
-- it), then empty slots; an item table's note, ghost, arrow, arrowDir and
-- pulse mark its slot (SetNote, SetGhost, SetArrow, SetPulse). on.update(g, slot, item, index) fills a slot
-- further, on.click(g, slot, item, index, button), on.enter(g, slot, item,
-- index) for a tooltip (leaving hides GameTooltip), on.drag(g, slot, item,
-- index, button) and on.dragStop(g, slot, item, index). A clicked item
-- stays marked (opts.selectable; the same table, or the same key).
-- g:GetData(), g:GetSelected(), g:SetSelected(item), g:SetOffset(row).
local function MakeItemGrid(g, opts, h, on)
  local size, sp, ROOM = opts.slotSize, opts.spacing, opts.barRoom
  g.data, g.emptyCount, g.offset, g.slots, g.cols, g.rows = {}, 0, 0, {}, 1, 0
  if opts.backdrop then AddPanel(g, 0, 0, 0, 0.45, 0.23, 0.23, 0.23, 1) end

  -- the scroll bar beside the slots: a plain slider, 0 (top) to the last row offset
  local bar = CreateFrame("Slider", nil, g)
  bar:SetOrientation("VERTICAL")
  bar:EnableMouse(true)
  bar:SetWidth(10)
  bar:SetPoint("TOPRIGHT", g, "TOPRIGHT", 0, 0)
  bar:SetPoint("BOTTOMRIGHT", g, "BOTTOMRIGHT", 0, 0)
  local track = bar:CreateTexture(nil, "BACKGROUND")
  track:SetAllPoints(bar)
  track:SetColorTexture(0, 0, 0, 0.35)
  local thumb = bar:CreateTexture(nil, "OVERLAY")
  thumb:SetColorTexture(0.6, 0.49, 0.24, 0.9)
  thumb:SetSize(8, 24)
  bar:SetThumbTexture(thumb)
  bar:SetMinMaxValues(0, 0)
  bar:SetValueStep(1)
  bar:SetValue(0)
  bar:SetScript("OnValueChanged", function(_, value)
    if not g.settingBar then g:SetOffset(math.floor(value + 0.5)) end
  end)
  bar:Hide()
  g.scrollBar = bar

  local function Wheel(_, delta) g:SetOffset(g.offset - delta) end
  g:EnableMouseWheel(true)
  g:SetScript("OnMouseWheel", Wheel)

  g.empty = g:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  g.empty:SetPoint("TOPLEFT", g, "TOPLEFT", 6, -6)
  g.empty:SetPoint("RIGHT", g, "RIGHT", -(ROOM + 6), 0)
  g.empty:SetJustifyH("LEFT")
  g.empty:SetText(opts.emptyText or "")

  local function MakeSlot()
    local b = CreateFrame("Button", nil, g)
    b:SetSize(size, size)
    MakeItemSlot(b, opts)
    b:EnableMouseWheel(true)
    b:SetScript("OnMouseWheel", Wheel)
    b:SetScript("OnClick", function(self, button)
      if not self.index then return end
      if opts.selectable then
        g.selected = self.data
        g:Refresh()
      end
      Call(h, on.click, g, self, self.data, self.index, button)
    end)
    if on.enter then
      b:SetScript("OnEnter", function(self)
        if self.index then Call(h, on.enter, g, self, self.data, self.index) end
      end)
      b:SetScript("OnLeave", function() GameTooltip:Hide() end)
    end
    if on.drag then
      b:SetScript("OnDragStart", function(self, button)
        if self.index then Call(h, on.drag, g, self, self.data, self.index, button) end
      end)
    end
    if on.dragStop then
      b:SetScript("OnDragStop", function(self)
        if self.index then Call(h, on.dragStop, g, self, self.data, self.index) end
      end)
    end
    b:Hide()
    return b
  end

  local function Same(a, b)
    if a == nil or b == nil then return false end
    if a == b then return true end
    return type(a) == "table" and type(b) == "table" and a.key ~= nil and a.key == b.key
  end

  -- As many slots as fit (more are made when it grows), then redrawn.
  function g:Layout()
    if self.laying then return end
    self.laying = true
    local step = size + sp
    self.cols = math.max(1, math.floor(((self:GetWidth() or 0) - ROOM + sp) / step + 0.000001))
    self.rows = math.max(0, math.floor(((self:GetHeight() or 0) + sp) / step + 0.000001))
    for i = #self.slots + 1, self.cols * self.rows do self.slots[i] = MakeSlot() end
    for i, b in ipairs(self.slots) do
      local c, r = (i - 1) % self.cols, math.floor((i - 1) / self.cols)
      b:ClearAllPoints()
      b:SetPoint("TOPLEFT", self, "TOPLEFT", c * step, -r * step)
    end
    self:Refresh()
    self.laying = false
  end

  -- Shows the items (kept, not copied), then \`empty\` empty slots.
  function g:SetData(items, empty)
    self.data = items or {}
    self.emptyCount = math.max(0, math.floor(tonumber(empty) or 0))
    self:Refresh()
  end
  function g:GetData() return self.data end
  function g:GetSelected() return self.selected end
  function g:SetSelected(item)
    self.selected = item
    self:Refresh()
  end

  local function TotalRows(self)
    return math.ceil((#self.data + self.emptyCount) / self.cols)
  end

  -- Scrolls so that row n + 1 is the top row.
  function g:SetOffset(n)
    n = math.max(0, math.min(math.floor(n), TotalRows(self) - self.rows))
    if n ~= self.offset then
      self.offset = n
      self:Refresh()
    end
  end

  -- Fills the slots from the items at the offset, then the empty slots; the rest hide.
  function g:Refresh()
    local last = math.max(0, TotalRows(self) - self.rows)
    if self.offset > last then self.offset = last end
    local shown, n = self.cols * self.rows, #self.data
    for i, b in ipairs(self.slots) do
      local index = self.offset * self.cols + i
      if i <= shown and index <= n then
        local item = self.data[index]
        b.index, b.data = index, item
        b:SetItem(item)
        b:SetSelected(opts.selectable and Same(self.selected, item))
        local t = type(item) == "table" and item or nil
        b:SetNote(t and t.note or "")
        b:SetGhost(t and t.ghost)
        b:SetArrow(t and t.arrow, t and t.arrowDir)
        b:SetPulse(t and t.pulse)
        Call(h, on.update, self, b, item, index)
        b:Show()
      elseif i <= shown and index <= n + self.emptyCount then
        b.index, b.data = nil, nil
        b:SetItem(nil)
        b:SetSelected(false)
        b:SetNote("")
        b:SetGhost(false)
        b:SetArrow(nil)
        b:SetPulse(false)
        b:Show()
      else
        b.index, b.data = nil, nil
        b:SetPulse(false)
        b:Hide()
      end
    end
    self.empty:SetShown(n == 0)
    self.settingBar = true
    bar:SetMinMaxValues(0, last)
    bar:SetValue(self.offset)
    self.settingBar = false
    bar:SetShown(last > 0)
  end

  g:SetScript("OnSizeChanged", function(self) self:Layout() end)
  g:Layout()
end`,

  MakeStates: `-- Layout states: f:SetState(name) shows the widgets a state shows (a widget
-- some state shows is hidden in the others), hides the ones it hides, and
-- sets its props (text, title, disabled, checked, selected, money, hidden);
-- leaving it puts the props back as the layout has them. f:GetState().
local function SetStateProp(o, key, v)
  if key == "text" then
    o:SetText(v)
  elseif key == "title" then
    if o.title then o.title:SetText(v) elseif o.SetTitle then o:SetTitle(v) end
  elseif key == "disabled" then
    if v then o:Disable() else o:Enable() end
  elseif key == "checked" then
    o:SetChecked(v and true or false)
  elseif key == "selected" then
    if o.SetSelected then o:SetSelected(v and true or false)
    elseif v then o:LockHighlight() else o:UnlockHighlight() end
  elseif key == "money" then
    o:SetMoney(v)
  elseif key == "hidden" then
    o:SetShown(not v)
  end
end
local function MakeStates(f, states, controlled, base)
  local function Frame(id)
    local o = f[id]
    if o and o.box then o = o.box end
    return o
  end
  local current
  function f.SetState(_, name)
    local st = states[name]
    if not st then error("no state " .. tostring(name), 2) end
    for id, props in pairs(base) do
      local o = Frame(id)
      if o then for key, v in pairs(props) do SetStateProp(o, key, v) end end
    end
    for id, props in pairs(st.props) do
      local o = Frame(id)
      if o then for key, v in pairs(props) do SetStateProp(o, key, v) end end
    end
    for id in pairs(controlled) do
      local o = Frame(id)
      if o then o:SetShown(st.show[id] == true) end
    end
    for id in pairs(st.hide) do
      local o = Frame(id)
      if o then o:Hide() end
    end
    current = name
  end
  function f.GetState() return current end
end`,

  MakeDropdown: `-- A button that opens a menu of choices. dd:SetItems({ { value = , text = }, ... }),
-- dd:SetValue(value), dd:GetValue(). Picking a choice calls the handler
-- onSelect(dd, value, text).
local function MakeDropdown(dd, h, onSelect)
  dd.items = {}
  AddPanel(dd, 0.04, 0.04, 0.04, 0.92, 0.42, 0.35, 0.23, 1)
  dd.text = dd:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  dd.text:SetPoint("LEFT", dd, "LEFT", 8, 0)
  dd.text:SetPoint("RIGHT", dd, "RIGHT", -28, 0)
  dd.text:SetJustifyH("LEFT")
  dd.text:SetWordWrap(false)
  local arrow = dd:CreateTexture(nil, "ARTWORK")
  arrow:SetTexture("Interface\\\\ChatFrame\\\\ChatFrameExpandArrow")
  arrow:SetSize(16, 16)
  arrow:SetPoint("RIGHT", dd, "RIGHT", -6, 0)
  if arrow.SetRotation then arrow:SetRotation(-math.pi / 2) end

  local menu = CreateFrame("Frame", nil, dd)
  menu:SetFrameStrata("FULLSCREEN_DIALOG")
  menu:SetPoint("TOPLEFT", dd, "BOTTOMLEFT", 0, -2)
  menu:SetPoint("TOPRIGHT", dd, "BOTTOMRIGHT", 0, -2)
  menu:SetHeight(8)
  menu:EnableMouse(true)
  AddPanel(menu, 0.06, 0.06, 0.08, 0.97, 0.5, 0.42, 0.1, 0.9)
  menu:Hide()
  menu.buttons = {}
  dd.menu = menu

  function dd:SetItems(items)
    self.items = items or {}
    for i, item in ipairs(self.items) do
      local b = menu.buttons[i]
      if not b then
        b = CreateFrame("Button", nil, menu)
        b:SetHeight(16)
        b:SetPoint("TOPLEFT", menu, "TOPLEFT", 4, -4 - (i - 1) * 16)
        b:SetPoint("TOPRIGHT", menu, "TOPRIGHT", -4, -4 - (i - 1) * 16)
        local light = b:CreateTexture(nil, "HIGHLIGHT")
        light:SetAllPoints(b)
        light:SetColorTexture(1, 1, 1, 0.1)
        b.text = b:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
        b.text:SetPoint("LEFT", b, "LEFT", 4, 0)
        b.text:SetJustifyH("LEFT")
        b:SetScript("OnClick", function(self)
          menu:Hide()
          local picked = dd.items[self.index]
          if picked then
            dd:SetValue(picked.value)
            Call(h, onSelect, dd, picked.value, picked.text)
          end
        end)
        menu.buttons[i] = b
      end
      b.index = i
      b.text:SetText(item.text)
      b:Show()
    end
    for i = #self.items + 1, #menu.buttons do menu.buttons[i]:Hide() end
    menu:SetHeight(#self.items * 16 + 8)
    self:SetValue(self.value)
  end

  -- Shows the choice of this value (the first, when none has it).
  function dd:SetValue(value)
    local shown = self.items[1]
    for _, item in ipairs(self.items) do
      if item.value == value then shown = item end
    end
    self.value = shown and shown.value or nil
    self.text:SetText(shown and shown.text or "")
  end

  function dd:GetValue() return self.value end

  dd:RegisterForClicks("LeftButtonUp")
  dd:SetScript("OnClick", function() menu:SetShown(not menu:IsShown()) end)
  dd:HookScript("OnHide", function() menu:Hide() end)
end`,

  WhenFrameExists: `-- Runs build(frame) once, as soon as the game frame of this global name
-- exists: at once when it's there, else when its Blizzard addon has loaded
-- (EventUtil.ContinueOnAddOnLoaded when the client has it, else an
-- ADDON_LOADED watcher). Nothing touches the frame before.
local function WhenFrameExists(name, addon, build)
  local done = false
  local function Try()
    local frame = _G[name]
    if done or type(frame) ~= "table" then return done end
    done = true
    build(frame)
    return true
  end
  if Try() then return end
  if addon and EventUtil and EventUtil.ContinueOnAddOnLoaded then
    EventUtil.ContinueOnAddOnLoaded(addon, Try)
    return
  end
  -- (no addon named: any addon that loads may have made it)
  local watcher = CreateFrame("Frame")
  watcher:RegisterEvent("ADDON_LOADED")
  watcher:SetScript("OnEvent", function(self, _, loaded)
    if (addon == nil or loaded == addon) and Try() then self:UnregisterEvent("ADDON_LOADED") end
  end)
end`,

  GameObject: `-- One of the game frame's own parts by its path under the frame
-- ("CloseButton", "Tabs.#last" for the last of its tabs); nil when it isn't there.
local function GameObject(frame, path)
  local o = frame
  for part in string.gmatch(path, "[^.]+") do
    if type(o) ~= "table" then return nil end
    if part == "#last" then o = o[#o] else o = o[part] end
  end
  if type(o) == "table" and o.GetObjectType then return o end
  return nil
end`,

  MakeRegion: `-- An invisible frame over a named part of a game frame, for widgets to
-- anchor to: on the game's own object for it when there is one (key), else
-- placed by place(region) as the designer knows it.
local function MakeRegion(frame, key, place)
  local region = CreateFrame("Frame", nil, frame)
  local real = key and GameObject(frame, key)
  if real then
    region:SetAllPoints(real)
  else
    place(region)
  end
  return region
end`,

  MakeGrip: `-- The resize triangle: dragging grip resizes frame between its smallest and
-- largest sizes (0: the frame's own size when the grip is made for the
-- smallest; up to the screen's edges for the largest, as it grows right and
-- down from its top left). For a game frame (game) it isn't left "user
-- placed", so the game keeps placing it as before. store(): a table to keep
-- the size in under key (nil: not kept); a kept size comes back whenever the
-- frame shows. h[handler](grip, width, height) runs after each drag.
local function MakeGrip(grip, frame, minW, minH, maxW, maxH, game, store, key, h, handler)
  local baseW, baseH = frame:GetWidth(), frame:GetHeight()
  local function Locked()
    return InCombatLockdown and InCombatLockdown() and frame.IsProtected and frame:IsProtected()
  end
  local function Bounds()
    local loW = minW > 0 and minW or baseW
    local loH = minH > 0 and minH or baseH
    local hiW, hiH = UIParent:GetWidth(), UIParent:GetHeight()
    local left, top = frame:GetLeft(), frame:GetTop()
    if left then hiW = hiW - left end
    if top then hiH = top end
    if maxW > 0 then hiW = math.min(hiW, maxW) end
    if maxH > 0 then hiH = math.min(hiH, maxH) end
    return loW, loH, math.max(loW, hiW), math.max(loH, hiH)
  end
  grip:EnableMouse(true)
  grip:SetFrameLevel(frame:GetFrameLevel() + 10)
  grip:SetNormalTexture("Interface\\\\ChatFrame\\\\UI-ChatIM-SizeGrabber-Up")
  grip:SetHighlightTexture("Interface\\\\ChatFrame\\\\UI-ChatIM-SizeGrabber-Highlight")
  grip:SetPushedTexture("Interface\\\\ChatFrame\\\\UI-ChatIM-SizeGrabber-Down")
  local sizing = false
  grip:SetScript("OnMouseDown", function(_, button)
    if button ~= "LeftButton" or Locked() then return end
    local loW, loH, hiW, hiH = Bounds()
    frame:SetResizable(true)
    if frame.SetResizeBounds then
      frame:SetResizeBounds(loW, loH, hiW, hiH)
    elseif frame.SetMinResize then
      frame:SetMinResize(loW, loH)
      frame:SetMaxResize(hiW, hiH)
    end
    sizing = true
    frame:StartSizing("BOTTOMRIGHT")
  end)
  grip:SetScript("OnMouseUp", function()
    if not sizing then return end
    sizing = false
    frame:StopMovingOrSizing()
    if game and frame.SetUserPlaced then frame:SetUserPlaced(false) end
    local w, ht = frame:GetWidth(), frame:GetHeight()
    local t = store and store()
    if t then t[key] = { math.floor(w + 0.5), math.floor(ht + 0.5) } end
    Call(h, handler, grip, w, ht)
  end)
  if store then
    local function Restore()
      local t = store()
      local size = t and t[key]
      if type(size) ~= "table" or type(size[1]) ~= "number" or type(size[2]) ~= "number" or Locked() then return end
      local loW, loH, hiW, hiH = Bounds()
      frame:SetSize(math.min(hiW, math.max(loW, size[1])), math.min(hiH, math.max(loH, size[2])))
    end
    Restore()
    frame:HookScript("OnShow", Restore)
  end
end`,

  AddGameTab: `-- A tab after a game frame's own tabs; returns the tab button, its .panel
-- an invisible frame over the whole game frame that holds the tab's page.
-- Choosing the tab hides the frame's own content and shows the panel;
-- choosing one of the game's tabs again hides the panel and gives the
-- content back. kind: how the frame switches its tabs:
--   "displayMode" (the auction house): through LibAHTab when it's there (the
--   library Auctionator and AH Broadcast add their tabs with, so all share
--   one row), else like it: SetDisplayMode({}) empties the frame, its own
--   SetDisplayMode brings a game tab back;
--   "panelTemplates": the tab joins the frame's tabs (PanelTemplates_SetNumTabs,
--   named <Frame>Tab<i> and in .Tabs), so PanelTemplates_SetTab marks it;
--   while it's chosen, the frame's own parts (parts: its children before any
--   additions) are hidden, but for its tabs and its close button.
local function AddGameTab(frame, kind, id, text, title, template, gap, parts, h, handler)
  local panel = CreateFrame("Frame", nil, frame)
  panel:SetAllPoints(frame)
  panel:Hide()
  title = (title ~= "" and title) or text
  local lib = kind == "displayMode" and LibStub and LibStub("LibAHTab-1-0", true)
  if lib and pcall(lib.CreateTab, lib, id, panel, text, title) then
    local tab = lib:GetButton(id)
    tab.panel = panel
    panel:HookScript("OnShow", function() Call(h, handler, tab, tab:GetID(), panel) end)
    return tab
  end

  frame.designerTabs = frame.designerTabs or {} -- tabs that generated layouts added, in order (all addons)
  local added = frame.designerTabs
  local index, name
  if kind == "panelTemplates" then
    index = (frame.numTabs or (frame.Tabs and #frame.Tabs) or 0) + 1
    name = frame:GetName() and (frame:GetName() .. "Tab" .. index)
    if name and _G[name] ~= nil then name = nil end
  else
    index = (frame.Tabs and #frame.Tabs or 0) + #added + 1
  end
  local tab = CreateFrame("Button", name, frame, template)
  tab:SetID(index)
  tab:SetText(text)
  if PanelTemplates_TabResize then PanelTemplates_TabResize(tab, 20, nil, 70) end
  local before = added[#added] or GameObject(frame, "Tabs.#last")
  if kind == "panelTemplates" and frame:GetName() then before = _G[frame:GetName() .. "Tab" .. (index - 1)] or before end
  if before then tab:SetPoint("TOPLEFT", before, "TOPRIGHT", gap, 0) else tab:SetPoint("TOPLEFT", frame, "BOTTOMLEFT", 20, 2) end
  added[#added + 1] = tab
  tab.panel = panel
  if kind == "panelTemplates" then
    if frame.Tabs then table.insert(frame.Tabs, tab) end
    PanelTemplates_SetNumTabs(frame, index)
  end

  local hidden, oldTitle = {}, nil
  local function Deselect()
    if not panel:IsShown() then return end
    panel:Hide()
    for _, child in ipairs(hidden) do child:Show() end
    hidden = {}
    if oldTitle and frame.SetTitle then frame:SetTitle(oldTitle) end
    oldTitle = nil
    if kind ~= "panelTemplates" then PanelTemplates_DeselectTab(tab) end
  end
  local function Select()
    if panel:IsShown() then return end
    if frame.GetTitleText and frame.SetTitle then
      oldTitle = frame:GetTitleText():GetText()
      frame:SetTitle(title)
    end
    if kind == "displayMode" then
      for _, other in ipairs(added) do
        if other ~= tab and other.panel and other.panel:IsShown() and other.Deselect then other.Deselect() end
      end
      frame:SetDisplayMode({})
      frame.displayMode = nil
      for _, t in ipairs(frame.Tabs or {}) do PanelTemplates_DeselectTab(t) end
      PanelTemplates_SelectTab(tab)
    else
      PanelTemplates_SetTab(frame, index)
      local keep = { [frame.CloseButton or false] = true }
      for i = 1, frame.numTabs or 0 do
        local t = (frame.Tabs and frame.Tabs[i]) or (frame:GetName() and _G[frame:GetName() .. "Tab" .. i])
        if t then keep[t] = true end
      end
      for _, child in ipairs(parts) do
        if not keep[child] and child:IsShown() then
          child:Hide()
          hidden[#hidden + 1] = child
        end
      end
    end
    panel:Show()
    Call(h, handler, tab, index, panel)
  end
  tab.Deselect = Deselect
  tab:SetScript("OnClick", Select)
  -- a game tab chosen: by a click (before the game shows its page), or by code
  if kind == "displayMode" then
    hooksecurefunc(frame, "SetDisplayMode", function(_, mode)
      if type(mode) == "table" and #mode > 0 then Deselect() end
    end)
  else
    for i = 1, index - 1 do
      local t = (frame.Tabs and frame.Tabs[i]) or (frame:GetName() and _G[frame:GetName() .. "Tab" .. i])
      if t and t ~= tab then t:HookScript("PreClick", Deselect) end
    end
    hooksecurefunc("PanelTemplates_SetTab", function(f, n)
      if f == frame and n ~= index then Deselect() end
    end)
  end
  -- closed while chosen: it opens on the game's own content next time
  frame:HookScript("OnHide", Deselect)
  if kind ~= "panelTemplates" then PanelTemplates_DeselectTab(tab) end
  return tab
end`,
};
