-- A copy of packages/core/test/lua/uimock.lua, with what Oracle's tests
-- need added at the end ("Oracle's additions"). Keep the two in step by
-- hand when the core's changes.
--
-- uimock: a stand-in for the game's frame API, enough to run a generated
-- layout file in plain Lua 5.1 and check it: frames keep their points and
-- sizes and work out their rectangles like the game (anchors, two-point
-- stretching, text sizes), scripts are set, hooked and fired, buttons
-- click, check boxes toggle, sliders clamp, templates add their parts.
--
-- It's strict: a method the mock doesn't know is an error (a typo in the
-- generated code fails the test instead of passing quietly).

local M = {}
M.SCREEN_W, M.SCREEN_H = 1366, 768
M.frames = {}       -- every frame and region made, in order
M.textSizes = {}    -- ["font|text"] = { w, h }: text sizes measured with the designer's font
M.tooltip = { shown = false }

local Methods = {}

-- fields and methods a frame may or may not have in the game (nil, not an error, when missing)
M.MAYBE = { Tabs = true, CloseButton = true, SetDisplayMode = true, SetMinResize = true, SetMaxResize = true }

-- methods that only need to exist (their effect doesn't matter here)
local QUIET = {
  "SetToplevel", "EnableMouse", "SetClampedToScreen", "SetMovable", "SetResizable", "RegisterForDrag",
  "RegisterForClicks", "SetNormalTexture", "SetHighlightTexture", "SetPushedTexture", "SetJustifyV",
  "SetWordWrap", "SetAutoFocus", "SetMultiLine", "SetOrientation", "SetValueStep", "SetObeyStepOnDrag",
  "SetStatusBarTexture", "SetStatusBarColor", "SetVertexColor", "SetRotation", "SetBackdropColor",
  "EnableMouseWheel", "StartMoving", "SetHitRectInsets",
}
for _, name in ipairs(QUIET) do Methods[name] = function() end end

local function New(otype, name, parent, template)
  local o = { otype = otype, name = name, parent = parent, template = template, shown = true,
              points = {}, scripts = {}, level = 1 }
  setmetatable(o, { __index = function(_, k)
    local m = Methods[k]
    if m ~= nil then return m end
    if type(k) == "string" and k:match("^%u") and not M.MAYBE[k] then
      error("uimock: no method " .. k .. " on a " .. otype, 2)
    end
    return nil
  end })
  M.frames[#M.frames + 1] = o
  if name then _G[name] = o end
  return o
end

local function Fire(self, script, ...)
  local fn = self.scripts[script]
  if fn then return fn(self, ...) end
end
M.Fire = Fire

---------------------------------------------------------------------------
-- geometry

-- where a point sits along each axis: 0 left/bottom, 0.5 centre, 1 right/top
local function Fractions(p)
  local fx = p:find("LEFT") and 0 or p:find("RIGHT") and 1 or 0.5
  local fy = p:find("TOP") and 1 or p:find("BOTTOM") and 0 or 0.5
  return fx, fy
end

-- The size a frame has of itself (SetSize, or a text's own size).
local function OwnSize(o)
  local w, h = o.w, o.h
  if o.otype == "FontString" then
    local size = M.textSizes[tostring(o.font) .. "|" .. tostring(o.text or "")]
    if size then
      w = w or size[1]
      h = h or size[2]
    else
      w = w or #(tostring(o.text or "")) * 6
      h = h or 12
    end
  end
  return w or 0, h or 0
end

-- left, bottom, width, height (y up, as in the game); nil when it has no points
local function Resolve(o, depth)
  if o == M.UIParent then return 0, 0, M.SCREEN_W, M.SCREEN_H end
  depth = depth or 0
  if depth > 100 then error("uimock: anchor cycle") end
  if #o.points == 0 then return nil end
  local hx, vy = {}, {}
  for _, p in ipairs(o.points) do
    local rel = p.rel or o.parent or M.UIParent
    local l, b, w, h = Resolve(rel, depth + 1)
    if not l then error("uimock: anchored to a frame that has no points") end
    local rfx, rfy = Fractions(p.relPoint)
    local fx, fy = Fractions(p.point)
    hx[#hx + 1] = { f = fx, v = l + rfx * w + p.x }
    vy[#vy + 1] = { f = fy, v = b + rfy * h + p.y }
  end
  -- Per axis, as the game does: both edges fixed stretch it; one edge fixed
  -- places it with its own size (a centre on that axis is ignored then);
  -- only a centre: its own size around it. The last anchor on a point wins.
  local function Solve(cs, own)
    local lo, hi, mid
    for _, c in ipairs(cs) do
      if c.f == 0 then lo = c.v elseif c.f == 1 then hi = c.v else mid = c.v end
    end
    if lo and hi then return lo, math.max(0, hi - lo) end
    if lo then return lo, own end
    if hi then return hi - own, own end
    return mid - own / 2, own
  end
  local ow, oh = OwnSize(o)
  local x, w = Solve(hx, ow)
  local y, h = Solve(vy, oh)
  return x, y, w, h
end
M.Resolve = Resolve

---------------------------------------------------------------------------
-- every region

function Methods:GetObjectType() return self.otype end
function Methods:GetName() return self.name end
function Methods:GetParent() return self.parent end
function Methods:Show() local was = self.shown; self.shown = true; if not was then Fire(self, "OnShow") end end
function Methods:Hide() local was = self.shown; self.shown = false; if was then Fire(self, "OnHide") end end
function Methods:SetShown(on) if on then self:Show() else self:Hide() end end
function Methods:IsShown() return self.shown end
function Methods:IsVisible()
  if not self.shown then return false end
  if self.parent then return self.parent:IsVisible() end
  return true
end

function Methods:SetPoint(point, rel, relPoint, x, y)
  assert(type(point) == "string", "SetPoint needs a point")
  if type(rel) == "number" then rel, relPoint, x, y = nil, nil, rel, relPoint end
  if type(rel) == "string" then rel = _G[rel] end
  if rel ~= nil and type(rel) ~= "table" then error("uimock: SetPoint relative to a " .. type(rel)) end
  local p = { point = point, rel = rel, relPoint = relPoint or point, x = x or 0, y = y or 0 }
  for i, q in ipairs(self.points) do
    if q.point == point then self.points[i] = p; return end
  end
  self.points[#self.points + 1] = p
end
function Methods:SetAllPoints(rel)
  self.points = {}
  self:SetPoint("TOPLEFT", rel, "TOPLEFT", 0, 0)
  self:SetPoint("BOTTOMRIGHT", rel, "BOTTOMRIGHT", 0, 0)
end
function Methods:ClearAllPoints() self.points = {} end
function Methods:GetNumPoints() return #self.points end

function Methods:SetSize(w, h) self.w, self.h = w, h; M.Relayout() end
function Methods:SetWidth(w) self.w = w; M.Relayout() end
function Methods:SetHeight(h) self.h = h; M.Relayout() end
function Methods:GetRect() return Resolve(self) end
function Methods:GetWidth() local _, _, w = Resolve(self); return w or (OwnSize(self)) end
function Methods:GetHeight() local _, _, _, h = Resolve(self); if h then return h end; local _, oh = OwnSize(self); return oh end
function Methods:GetSize() return self:GetWidth(), self:GetHeight() end
function Methods:GetLeft() return (Resolve(self)) end
function Methods:GetBottom() local _, b = Resolve(self); return b end
function Methods:GetTop() local _, b, _, h = Resolve(self); return b and b + h end
function Methods:GetRight() local l, _, w = Resolve(self); return l and l + w end

function Methods:SetAlpha(a) self.alpha = a end
function Methods:GetAlpha() return self.alpha or 1 end
function Methods:SetFrameLevel(n) self.level = n end
function Methods:GetFrameLevel() return self.level end
function Methods:SetFrameStrata(s) self.strata = s end

---------------------------------------------------------------------------
-- frames

function Methods:CreateFontString(name, layer, font)
  local fs = New("FontString", name, self)
  fs.layer, fs.font = layer, font
  return fs
end
function Methods:CreateTexture(name, layer)
  local t = New("Texture", name, self)
  t.layer = layer
  return t
end
function Methods:SetScript(script, fn) self.scripts[script] = fn end
function Methods:GetScript(script) return self.scripts[script] end
function Methods:HookScript(script, fn)
  local old = self.scripts[script]
  if not old then self.scripts[script] = fn; return end
  self.scripts[script] = function(...) old(...); return fn(...) end
end
function Methods:SetResizeBounds(a, b, c, d) self.bounds = { a, b, c, d } end
function Methods:StartSizing(point) self.sizingFrom = point end
function Methods:StopMovingOrSizing() self.sizingFrom = nil end
function Methods:SetUserPlaced(on) self.userPlaced = on and true or false end
function Methods:IsUserPlaced() return self.userPlaced or false end
function Methods:IsProtected() return false end
function Methods:SetID(id) self.id = id end
function Methods:GetID() return self.id or 0 end
function Methods:IsObjectType(t) return self.otype == t or (t == "Frame" and self.otype ~= "FontString" and self.otype ~= "Texture") end
function Methods:GetChildren()
  local out = {}
  for _, o in ipairs(M.frames) do
    if o.parent == self and o.otype ~= "FontString" and o.otype ~= "Texture" then out[#out + 1] = o end
  end
  return unpack(out)
end
function Methods:RegisterEvent(ev) self.events = self.events or {}; self.events[ev] = true end
function Methods:UnregisterEvent(ev) if self.events then self.events[ev] = nil end end
function Methods:SetTitle(t)
  self.titleText = self.titleText or self:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  self.titleText:SetText(t)
end
function Methods:GetTitleText()
  self.titleText = self.titleText or self:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  return self.titleText
end

-- text
function Methods:SetText(t)
  self.text = t
  if self.otype == "EditBox" then Fire(self, "OnTextChanged", false) end
end
function Methods:GetText()
  if self.otype == "EditBox" then return self.text or "" end
  return self.text
end
function Methods:SetFontObject(font) self.font = font end
function Methods:SetJustifyH(j) self.justifyH = j end
function Methods:SetTextColor(r, g, b, a) self.textColor = { r, g, b, a } end

-- buttons
function Methods:Click(button)
  if self.disabled then return end
  if self.otype == "CheckButton" then self.checked = not self.checked end
  Fire(self, "PreClick", button or "LeftButton", false)
  Fire(self, "OnClick", button or "LeftButton", false)
  Fire(self, "PostClick", button or "LeftButton", false)
end
function Methods:Enable() self.disabled = false end
function Methods:Disable() self.disabled = true end
function Methods:IsEnabled() return not self.disabled end
function Methods:LockHighlight() self.lit = true end
function Methods:UnlockHighlight() self.lit = false end
function Methods:SetChecked(on) self.checked = on and true or false end
function Methods:GetChecked() return self.checked or false end

-- edit boxes
function Methods:SetMaxLetters(n) self.maxLetters = n end
function Methods:SetNumeric(on) self.numeric = on end
function Methods:SetFocus() self.focused = true; Fire(self, "OnEditFocusGained") end
function Methods:ClearFocus()
  if not self.focused then return end
  self.focused = false
  Fire(self, "OnEditFocusLost")
end
function Methods:HasFocus() return self.focused or false end

-- sliders and bars
function Methods:SetMinMaxValues(a, b)
  self.minValue, self.maxValue = a, b
  if self.value then self:SetValue(self.value) end
end
function Methods:GetMinMaxValues() return self.minValue or 0, self.maxValue or 0 end
function Methods:SetValue(v)
  v = math.max(self.minValue or 0, math.min(self.maxValue or 0, v))
  if v == self.value then return end
  self.value = v
  Fire(self, "OnValueChanged", v, false)
end
function Methods:GetValue() return self.value or 0 end
function Methods:SetThumbTexture(t) self.thumb = t end

-- textures
function Methods:SetColorTexture(r, g, b, a) self.color = { r, g, b, a } end
function Methods:SetTexture(t) self.texture = t end

-- scroll frames and backdrops
function Methods:SetScrollChild(c) self.child = c; c.parent = self end
function Methods:SetBackdrop(b) self.backdrop = b end

---------------------------------------------------------------------------
-- making frames, with the parts the game's templates add

local TEMPLATES = {
  BasicFrameTemplateWithInset = function(f)
    f.CloseButton = M.CreateFrame("Button", nil, f)
    f.CloseButton:SetScript("OnClick", function() f:Hide() end)
  end,
  UIPanelButtonTemplate = function() end,
  UICheckButtonTemplate = function(f) f.Text = f:CreateFontString(nil, "ARTWORK", "GameFontNormalSmall") end,
  InputBoxTemplate = function(f) f:SetScript("OnEscapePressed", function(self) self:ClearFocus() end) end,
  UIPanelScrollFrameTemplate = function(f) f.ScrollBar = M.CreateFrame("Slider", nil, f) end,
  PanelTopTabButtonTemplate = function(f) f.isTabTemplate = true end,
  PanelTabButtonTemplate = function(f) f.isTabTemplate = true; f.h = 32 end,
  AuctionHouseFrameDisplayModeTabTemplate = function(f) f.isTabTemplate = true; f.h = 32 end,
  BackdropTemplate = function() end,
}
M.TEMPLATES = TEMPLATES

local KNOWN_TYPES = { Frame = true, Button = true, CheckButton = true, EditBox = true, Slider = true,
                      StatusBar = true, ScrollFrame = true, PlayerModel = true }

function M.CreateFrame(otype, name, parent, template)
  if not KNOWN_TYPES[otype] then error("uimock: unknown frame type " .. tostring(otype), 2) end
  if template and not TEMPLATES[template] then error("uimock: unknown template " .. template, 2) end
  local f = New(otype, name, parent, template)
  if template then TEMPLATES[template](f) end
  return f
end

-- Fires OnSizeChanged on every frame whose size changed since the last look.
function M.Relayout()
  if M.relaying then return end
  M.relaying = true
  for _, f in ipairs(M.frames) do
    if f.scripts.OnSizeChanged and #f.points > 0 then
      local ok, _, _, w, h = pcall(Resolve, f)
      if ok and w and (w ~= f.lastW or h ~= f.lastH) then
        f.lastW, f.lastH = w, h
        Fire(f, "OnSizeChanged", w, h)
      end
    end
  end
  M.relaying = false
end

function M.Install()
  _G.CreateFrame = M.CreateFrame
  M.UIParent = New("Frame", "UIParent")
  M.UIParent.w, M.UIParent.h = M.SCREEN_W, M.SCREEN_H
  _G.UISpecialFrames = {}
  M.InstallPanelTemplates()
  _G.GameTooltip = {
    SetOwner = function(_, owner) M.tooltip.owner = owner end,
    SetText = function(_, text) M.tooltip.text = text end,
    AddLine = function(_, text) M.tooltip.text = (M.tooltip.text or "") .. "\n" .. text end,
    Show = function() M.tooltip.shown = true end,
    Hide = function() M.tooltip.shown = false end,
  }
end

---------------------------------------------------------------------------
-- the game's own windows, their tab systems and late loading

M.loaded = {}         -- addons loaded so far
M.addonFrames = {}    -- [addon] = function() that makes its frames
M.hooks = {}          -- what hooksecurefunc was asked to hook (for the tests)

-- Fires an event on every frame registered for it.
function M.FireEvent(ev, ...)
  local list = {}
  for _, f in ipairs(M.frames) do
    if f.events and f.events[ev] then list[#list + 1] = f end
  end
  for _, f in ipairs(list) do
    if f.events and f.events[ev] then Fire(f, "OnEvent", ev, ...) end
  end
end

local continueOn = {} -- EventUtil.ContinueOnAddOnLoaded callbacks by addon

-- Loads a (Blizzard) addon: makes its frames, then ADDON_LOADED.
function M.LoadAddOn(name)
  if M.loaded[name] then return end
  M.loaded[name] = true
  if M.addonFrames[name] then M.addonFrames[name]() end
  M.FireEvent("ADDON_LOADED", name)
  local list = continueOn[name]
  continueOn[name] = nil
  for _, fn in ipairs(list or {}) do fn() end
end

local function GetTab(frame, i)
  return (frame.Tabs and frame.Tabs[i]) or (frame:GetName() and _G[frame:GetName() .. "Tab" .. i])
end

function M.InstallPanelTemplates()
  _G.PanelTemplates_TabResize = function(tab, padding)
    tab.w = #tostring(tab.text or "") * 7 + (padding or 0) * 2
  end
  _G.PanelTemplates_SelectTab = function(b) b.tabSelected = true end
  _G.PanelTemplates_DeselectTab = function(b) b.tabSelected = false end
  _G.PanelTemplates_UpdateTabs = function(frame)
    for i = 1, frame.numTabs or 0 do
      local t = GetTab(frame, i)
      if t then t.tabSelected = (i == frame.selectedTab) end
    end
  end
  _G.PanelTemplates_SetNumTabs = function(frame, n) frame.numTabs = n; PanelTemplates_UpdateTabs(frame) end
  _G.PanelTemplates_SetTab = function(frame, id) frame.selectedTab = id; PanelTemplates_UpdateTabs(frame) end
  _G.PanelTemplates_GetSelectedTab = function(frame) return frame.selectedTab end
end

-- hooksecurefunc(table, name, fn) or hooksecurefunc(name, fn): fn runs after the original.
local function Hook(tbl, name, fn)
  if type(tbl) == "string" then tbl, name, fn = _G, tbl, name end
  local old = tbl[name]
  assert(type(old) == "function", "hooksecurefunc: no function " .. tostring(name))
  M.hooks[#M.hooks + 1] = name
  tbl[name] = function(...)
    local a, b, c, d = old(...)
    fn(...)
    return a, b, c, d
  end
end

-- A window like the game's UI panels: a size, a place, a close button, a title.
local function GameWindow(name, w, h)
  local f = New("Frame", name, M.UIParent)
  f.w, f.h = w, h
  f:SetPoint("TOPLEFT", M.UIParent, "TOPLEFT", 16, -116)
  f.CloseButton = M.CreateFrame("Button", nil, f)
  f.CloseButton:SetSize(24, 24)
  f.CloseButton:SetPoint("TOPRIGHT", f, "TOPRIGHT", 0, 0)
  f:SetTitle(name)
  return f
end
M.GameWindow = GameWindow

-- The auction house, as the modern UI makes it (Blizzard_AuctionHouseUI):
-- three tabs in .Tabs; SetDisplayMode(mode) shows the frames the mode names.
local function MakeAuctionHouse()
  local ah = GameWindow("AuctionHouseFrame", 800, 538)
  ah:SetTitle("Auction House")
  local modes = { { "BrowseResultsFrame" }, { "ItemSellFrame" }, { "AuctionsFrame" } }
  for _, mode in ipairs(modes) do
    local page = M.CreateFrame("Frame", nil, ah)
    page:SetAllPoints(ah)
    ah[mode[1]] = page
  end
  function ah:SetDisplayMode(mode)
    self.displayMode = mode
    local on = {}
    for _, key in ipairs(mode) do on[key] = true end
    for _, m in ipairs(modes) do self[m[1]]:SetShown(on[m[1]] or false) end
  end
  ah.Tabs = {}
  for i, text in ipairs({ "Buy", "Sell", "Auctions" }) do
    local t = M.CreateFrame("Button", nil, ah, "AuctionHouseFrameDisplayModeTabTemplate")
    t:SetID(i)
    t:SetText(text)
    PanelTemplates_TabResize(t, 20)
    if i == 1 then t:SetPoint("TOPLEFT", ah, "BOTTOMLEFT", 20, 2) else t:SetPoint("TOPLEFT", ah.Tabs[i - 1], "TOPRIGHT", 3, 0) end
    t:SetScript("OnClick", function()
      PanelTemplates_SetTab(ah, i)
      ah:SetDisplayMode(modes[i])
    end)
    ah.Tabs[i] = t
  end
  PanelTemplates_SetNumTabs(ah, 3)
  PanelTemplates_SetTab(ah, 1)
  ah:SetDisplayMode(modes[1])
  ah:SetScript("OnShow", function(self) self:SetDisplayMode(modes[1]); PanelTemplates_SetTab(self, 1) end)
end

-- The character window (always there): tabs CharacterFrameTab1..3 (no .Tabs),
-- each showing one of its subframes, the PanelTemplates way.
local function MakeCharacterFrame()
  local cf = GameWindow("CharacterFrame", 338, 424)
  local subs = { "PaperDollFrame", "ReputationFrame", "TokenFrame" }
  for _, name in ipairs(subs) do
    local s = M.CreateFrame("Frame", name, cf)
    s:SetAllPoints(cf)
  end
  local function ShowSub(i)
    for j, name in ipairs(subs) do _G[name]:SetShown(i == j) end
  end
  for i, text in ipairs({ "Character", "Reputation", "Currency" }) do
    local t = M.CreateFrame("Button", "CharacterFrameTab" .. i, cf, "PanelTabButtonTemplate")
    t:SetID(i)
    t:SetText(text)
    PanelTemplates_TabResize(t, 20)
    if i == 1 then t:SetPoint("TOPLEFT", cf, "BOTTOMLEFT", 20, 2) else t:SetPoint("TOPLEFT", _G["CharacterFrameTab" .. (i - 1)], "TOPRIGHT", 3, 0) end
    t:SetScript("OnClick", function()
      ShowSub(i)
      PanelTemplates_SetTab(cf, i)
    end)
  end
  PanelTemplates_SetNumTabs(cf, 3)
  PanelTemplates_SetTab(cf, 1)
  ShowSub(1)
end

-- LibAHTab-1-0, as Auctionator ships it (the parts the generated code uses).
function M.InstallLibAHTab()
  local lib = { tabs = {}, ids = {} }
  function lib:CreateTab(id, attached, text, header)
    assert(AuctionHouseFrame, "Wait for the AH to open before creating your tab")
    if self.ids[id] then error("The tab id already exists") end
    if not self.root then
      self.root = M.CreateFrame("Frame", nil, AuctionHouseFrame)
      self.root:SetSize(10, 10)
      self.root:SetPoint("TOPLEFT", AuctionHouseFrame.Tabs[#AuctionHouseFrame.Tabs], "TOPRIGHT")
      hooksecurefunc(AuctionHouseFrame, "SetDisplayMode", function(_, mode)
        if mode ~= nil and #mode > 0 then
          for _, t in ipairs(lib.tabs) do t.frameRef:Hide(); PanelTemplates_DeselectTab(t) end
        end
      end)
    end
    local t = M.CreateFrame("Button", "LibAHFrame-1.0-" .. id, self.root, "AuctionHouseFrameDisplayModeTabTemplate")
    self.tabs[#self.tabs + 1] = t
    self.ids[id] = t
    t:SetText(text)
    if #self.tabs > 1 then t:SetPoint("TOPLEFT", self.tabs[#self.tabs - 1], "TOPRIGHT", 3, 0) else t:SetPoint("TOPLEFT", self.root, "TOPLEFT", 3, 0) end
    t.frameRef, t.tabHeader = attached, header or text
    attached:Hide()
    t:SetScript("OnClick", function() lib:SetSelected(id) end)
  end
  function lib:GetButton(id) return self.ids[id] end
  function lib:SetSelected(id)
    AuctionHouseFrame:SetDisplayMode({})
    AuctionHouseFrame.displayMode = nil
    for _, t in ipairs(self.tabs) do t.frameRef:Hide(); PanelTemplates_DeselectTab(t) end
    for _, t in ipairs(AuctionHouseFrame.Tabs) do PanelTemplates_DeselectTab(t) end
    local t = self.ids[id]
    PanelTemplates_SelectTab(t)
    AuctionHouseFrame:SetTitle(t.tabHeader)
    t.frameRef:Show()
  end
  _G.LibStub = function(name, silent)
    if name == "LibAHTab-1-0" then return lib end
    if not silent then error("no library " .. name) end
  end
  return lib
end

-- A sizing drag ends at (w, h): clamped to the resize bounds, as the game does.
function M.DragSizeTo(frame, w, h)
  assert(frame.sizingFrom, "not sizing")
  local b = frame.bounds or { 0, 0, math.huge, math.huge }
  frame:SetSize(math.max(b[1], math.min(b[3], w)), math.max(b[2], math.min(b[4], h)))
end

-- Installs the game frames: always-there ones at once, the others with their addon.
-- opts.eventUtil = false: a client without EventUtil.ContinueOnAddOnLoaded.
function M.InstallGame(opts)
  opts = opts or {}
  M.InstallPanelTemplates()
  _G.hooksecurefunc = Hook
  _G.InCombatLockdown = function() return M.combat or false end
  _G.C_AddOns = { IsAddOnLoaded = function(name) return M.loaded[name] or false end }
  if opts.eventUtil ~= false then
    _G.EventUtil = {
      ContinueOnAddOnLoaded = function(name, fn)
        if M.loaded[name] then fn() return end
        continueOn[name] = continueOn[name] or {}
        table.insert(continueOn[name], fn)
      end,
    }
  end
  M.addonFrames.Blizzard_AuctionHouseUI = MakeAuctionHouse
  MakeCharacterFrame()
end

---------------------------------------------------------------------------
-- Oracle's additions: the getters Oracle reads frames with, font objects,
-- atlases, the clock, and the game's other globals Oracle uses.

M.fontObjects = {}
M.TEXT_FACTOR = 0.5 -- a text is #text * size * this wide in the mock

function Methods:GetEffectiveScale() return self.scale or 1 end
function Methods:GetScale() return self.scale or 1 end
function Methods:SetScale(s) self.scale = s end
function Methods:GetPoint(i)
  local p = self.points[i or 1]
  if not p then return nil end
  return p.point, p.rel or self.parent, p.relPoint, p.x, p.y
end
function Methods:GetFrameStrata() return self.strata or "MEDIUM" end
function Methods:GetDebugName() return self.name end
function Methods:GetDrawLayer() return self.layer end
function Methods:IsMouseEnabled() return false end
function Methods:IsForbidden() return false end
function Methods:SetClampedToScreen() end
function Methods:GetRegions()
  local out = {}
  for _, o in ipairs(M.frames) do
    if o.parent == self and (o.otype == "FontString" or o.otype == "Texture") then out[#out + 1] = o end
  end
  return unpack(out)
end
local function FontOf(o)
  local f = o.font
  if type(f) == "string" then f = M.fontObjects[f] end
  return f
end
function Methods:GetFontObject() return FontOf(self) end
function Methods:GetFont()
  local f = FontOf(self)
  if f then return f.file, f.size, f.flags end
end
function Methods:GetTextColor()
  if self.textColor then return unpack(self.textColor) end
  local f = FontOf(self)
  if f then return unpack(f.color) end
end
function Methods:GetJustifyH() return self.justifyH or "CENTER" end
local function TextWidth(o)
  local f = FontOf(o)
  return #(tostring(o.text or "")) * (f and f.size or 12) * M.TEXT_FACTOR
end
function Methods:GetStringWidth() return TextWidth(self) end
function Methods:GetUnboundedStringWidth() return TextWidth(self) end
function Methods:GetStringHeight() local f = FontOf(self); return f and f.size or 12 end
function Methods:GetFontString() return self.fontString end
function Methods:GetAtlas() return self.atlas end
function Methods:SetAtlas(a) self.atlas = a end
-- the game's texture files the mock has (a path's file id; any other path is missing)
M.textureFiles = { ["interface\\paperdoll\\ui-paperdoll-slot-head"] = 136516 }
function Methods:GetTextureFileID()
  if type(self.texture) == "number" then return self.texture end
  if type(self.texture) == "string" then return M.textureFiles[self.texture:lower()] end
  return nil
end
-- a model's (PlayerModel)
function Methods:SetUnit(unit) self.unit = unit end
function Methods:GetTexture() return self.texture end
function Methods:GetTexCoord() return 0, 0, 0, 1, 1, 0, 1, 1 end
function Methods:GetVertexColor() return 1, 1, 1, 1 end

-- A font object as the game has them (GameFontNormal, ...).
function M.FontObject(name, file, size, flags, r, g, b)
  local f = {
    name = name, file = file, size = size, flags = flags or "", color = { r, g, b, 1 },
  }
  function f.GetName(self) return self.name end
  function f.GetObjectType() return "Font" end
  function f.GetFont(self) return self.file, self.size, self.flags end
  function f.GetTextColor(self) return unpack(self.color) end
  function f.GetShadowColor() return 0, 0, 0, 1 end
  function f.GetShadowOffset() return 1, -1 end
  function f.GetSpacing() return 0 end
  function f.GetJustifyH() return "CENTER" end
  function f.GetJustifyV() return "MIDDLE" end
  M.fontObjects[name] = f
  _G[name] = f
  return f
end

-- Timers run when the test says so (M.RunTimers), in order of their time.
M.now, M.clock = 0, 1766300000
M.timers = {}
function M.RunTimers(limit)
  for _ = 1, limit or 1000 do
    if #M.timers == 0 then return end
    table.sort(M.timers, function(a, b) if a.at ~= b.at then return a.at < b.at end return a.n < b.n end)
    local t = table.remove(M.timers, 1)
    if t.at > M.now then M.now = t.at end
    t.fn()
  end
end

M.printed = {}
function M.InstallOracleGlobals()
  local n = 0
  _G.C_Timer = { After = function(delay, fn) n = n + 1; M.timers[#M.timers + 1] = { at = M.now + delay, n = n, fn = fn } end }
  _G.time = function() return M.clock + math.floor(M.now) end
  _G.date = function(fmt, t) return os.date(fmt, t or _G.time()) end
  _G.print = function(...) local parts = {} for i = 1, select("#", ...) do parts[i] = tostring((select(i, ...))) end; M.printed[#M.printed + 1] = table.concat(parts, " ") end
  _G.SlashCmdList = {}
  _G.ReloadUI = function() M.reloaded = true end
  _G.GetBuildInfo = function() return "1.60.1", "99999", "Dec 1 2026", 16001 end
  _G.GetLocale = function() return "enUS" end
  _G.GetPhysicalScreenSize = function() return 2560, 1440 end
  _G.UnitName = function(unit) if unit == "player" then return "Testfirst", "Testsurname" end end
  _G.UnitFullName = function(unit) if unit == "player" then return "Testfirst", "Testrealm" end end
  _G.UnitIsPlayer = function(unit) return unit == "player" end
  _G.GetRealmName = function() return "Testrealm" end
  _G.GetNormalizedRealmName = function() return "Testrealm" end
  _G.GetGuildInfo = function() return "Test Guild Name" end
  _G.BNGetInfo = function() return 1, "Tagname#1234" end
  _G.C_Texture = { GetAtlasInfo = function(name)
    if name == "auctionhouse-nav-button" then return { width = 136, height = 32, file = 12345, leftTexCoord = 0.5, rightTexCoord = 1, tilesHorizontally = false } end
  end }
  _G.Screenshot = function() M.screenshots = (M.screenshots or 0) + 1; M.FireEvent("SCREENSHOT_SUCCEEDED") end
  _G.ShowUIPanel = function(f) f:Show() end
  _G.HideUIPanel = function(f) f:Hide() end
  _G.C_AddOns.LoadAddOn = function(name) M.LoadAddOn(name) return true end
  M.FontObject("GameFontNormal", "Fonts\\FRIZQT__.TTF", 12, "", 1, 0.82, 0)
  M.FontObject("GameFontHighlight", "Fonts\\FRIZQT__.TTF", 12, "", 1, 1, 1)
  M.FontObject("GameFontNormalSmall", "Fonts\\FRIZQT__.TTF", 10, "", 1, 0.82, 0)
  M.FontObject("GameFontHighlightSmall", "Fonts\\FRIZQT__.TTF", 10, "", 1, 1, 1)
end

return M
