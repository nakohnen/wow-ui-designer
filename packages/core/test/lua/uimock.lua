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

-- methods that only need to exist (their effect doesn't matter here)
local QUIET = {
  "SetToplevel", "EnableMouse", "SetClampedToScreen", "SetMovable", "SetResizable", "RegisterForDrag",
  "RegisterForClicks", "SetNormalTexture", "SetHighlightTexture", "SetPushedTexture", "SetJustifyV",
  "SetWordWrap", "SetAutoFocus", "SetMultiLine", "SetOrientation", "SetValueStep", "SetObeyStepOnDrag",
  "SetStatusBarTexture", "SetStatusBarColor", "SetVertexColor", "SetRotation", "SetBackdropColor",
  "EnableMouseWheel", "StartMoving", "StopMovingOrSizing", "SetUserPlaced",
}
for _, name in ipairs(QUIET) do Methods[name] = function() end end

local function New(otype, name, parent, template)
  local o = { otype = otype, name = name, parent = parent, template = template, shown = true,
              points = {}, scripts = {}, level = 1 }
  setmetatable(o, { __index = function(_, k)
    local m = Methods[k]
    if m ~= nil then return m end
    if type(k) == "string" and k:match("^%u") then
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
  local function Solve(cs)
    local a = cs[1]
    for i = #cs, 2, -1 do
      local c = cs[i]
      if c.f ~= a.f then
        local size = math.max(0, (c.v - a.v) / (c.f - a.f))
        return a.v - a.f * size, size
      end
    end
  end
  local ow, oh = OwnSize(o)
  local x, w = Solve(hx)
  if not x then w = ow; x = hx[#hx].v - hx[#hx].f * w end
  local y, h = Solve(vy)
  if not y then h = oh; y = vy[#vy].v - vy[#vy].f * h end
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
  Fire(self, "OnClick", button or "LeftButton", false)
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
  BackdropTemplate = function() end,
}
M.TEMPLATES = TEMPLATES

local KNOWN_TYPES = { Frame = true, Button = true, CheckButton = true, EditBox = true, Slider = true,
                      StatusBar = true, ScrollFrame = true }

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
  _G.PanelTemplates_TabResize = function(tab, padding)
    tab.w = #tostring(tab.text or "") * 7 + (padding or 0) * 2
  end
  _G.PanelTemplates_SelectTab = function(b) b.tabSelected = true end
  _G.PanelTemplates_DeselectTab = function(b) b.tabSelected = false end
  _G.GameTooltip = {
    SetOwner = function(_, owner) M.tooltip.owner = owner end,
    SetText = function(_, text) M.tooltip.text = text end,
    AddLine = function(_, text) M.tooltip.text = (M.tooltip.text or "") .. "\n" .. text end,
    Show = function() M.tooltip.shown = true end,
    Hide = function() M.tooltip.shown = false end,
  }
end

return M
