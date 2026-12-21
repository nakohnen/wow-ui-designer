// The small Lua functions a generated layout file carries: only the ones its
// widgets use go in, above Create. Lua 5.1, no globals.

export const HELPER_ORDER = [
  "Call", "AddPanel", "AddTooltip", "MakeMovable", "MakeDraggable", "MakeResizable", "CloseOnEscape",
  "MakeTextArea", "MakeSlider", "MakeStatusBar", "MakeTabs", "MakeScrollList", "MakeDropdown",
] as const;
export type HelperName = (typeof HELPER_ORDER)[number];

/** Which helpers a helper needs. */
export const HELPER_NEEDS: Partial<Record<HelperName, HelperName[]>> = {
  MakeTextArea: ["AddPanel"],
  MakeTabs: ["Call"],
  MakeScrollList: ["Call", "AddPanel"],
  MakeDropdown: ["Call", "AddPanel"],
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
-- onSelected(tabs, i, page).
local TAB_ROW = 24
local function MakeTabs(tabs, titles, h, onSelected)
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
    b:SetPoint("BOTTOMLEFT", tabs, "TOPLEFT", x, -TAB_ROW)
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

  MakeScrollList: `-- A list drawn on a fixed set of rows (as many as fit its height), moved
-- by the mouse wheel and a scroll bar. list:SetData(items) shows a list;
-- each row's row.text shows its item (or item.text), and the handler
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

  local function MakeRow(i)
    local row = CreateFrame("Button", nil, list)
    row:SetHeight(rowHeight)
    row:SetPoint("TOPLEFT", list, "TOPLEFT", 0, -(i - 1) * rowHeight)
    row:SetPoint("TOPRIGHT", list, "TOPRIGHT", -12, -(i - 1) * rowHeight)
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
    row.text = row:CreateFontString(nil, "OVERLAY", font)
    row.text:SetPoint("LEFT", row, "LEFT", 4, 0)
    row.text:SetPoint("RIGHT", row, "RIGHT", -4, 0)
    row.text:SetJustifyH("LEFT")
    row.text:SetWordWrap(false)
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
        row.text:SetText(type(item) == "table" and tostring(item.text or "") or tostring(item))
        row.mark:SetShown(opts.selectable and self.selected == index)
        Call(h, onUpdate, self, row, item, index)
        row:Show()
      else
        row.index = nil
        row:Hide()
      end
    end
    self.settingBar = true
    bar:SetMinMaxValues(0, last)
    bar:SetValue(self.offset)
    self.settingBar = false
    bar:SetShown(last > 0)
  end

  list:SetScript("OnSizeChanged", function(self) self:Layout() end)
  list:Layout()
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
};
