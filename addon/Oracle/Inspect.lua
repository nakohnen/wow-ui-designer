-- Inspect: describes frames, regions and fonts as plain tables, the way the
-- designer thinks of them: size, place on the screen, anchors (with the
-- frames they hang on by name), textures, texts and fonts.
--
-- Places are in UIParent's units with the origin at its top left and y
-- going down, as the designer's computeRects has them. Every read of the
-- game goes through Oracle.Get, so a missing method or a failing call
-- leaves a field out instead of stopping the answer.

local _, Oracle = ...

local Inspect = {}
Oracle.Inspect = Inspect

local Get, Num = Oracle.Get, Oracle.Num

local MAX_NODES = 400 -- frames and regions described in one answer, at most
local MAX_KIDS = 80   -- children or regions listed under one frame, at most
local MAX_TEXT = 300  -- characters of a text kept

local function Text(s)
  if type(s) ~= "string" then return nil end
  if #s > MAX_TEXT then return s:sub(1, MAX_TEXT) .. "..." end
  return s
end

local function Color(r, g, b, a)
  if type(r) ~= "number" then return nil end
  return { r = Num(r), g = Num(g), b = Num(b), a = Num(a or 1) }
end

-- Whether a value is one of the game's frames or regions.
function Inspect.IsObject(o)
  if type(o) ~= "table" then return false end
  local ok, fn = pcall(function() return o.GetObjectType end)
  return ok and type(fn) == "function"
end
local IsObject = Inspect.IsObject

-- How to name a frame an anchor hangs on: "$parent", its global name, its
-- path from a named frame ("AuctionHouseFrame.CloseButton"), else its type.
function Inspect.NameOf(obj, from)
  if obj == nil then return nil end
  if obj == UIParent then return "UIParent" end
  if from and obj == Get(from, "GetParent") then return "$parent" end
  local name = Get(obj, "GetName")
  if type(name) == "string" and name ~= "" then return name end
  local debug = Get(obj, "GetDebugName")
  if type(debug) == "string" and debug ~= "" then return debug end
  return "<" .. tostring(Get(obj, "GetObjectType") or "?") .. ">"
end
local NameOf = Inspect.NameOf

-- The key a child has in its parent's table ("CloseButton", "Tabs[2]"), if any.
function Inspect.KeyIn(parent, obj)
  if type(parent) ~= "table" then return nil end
  local found
  pcall(function()
    for k, v in pairs(parent) do
      if type(k) == "string" then
        if v == obj then found = k return end
        if type(v) == "table" and not IsObject(v) and #v > 0 and #v <= 50 then
          for i, x in ipairs(v) do
            if x == obj then found = k .. "[" .. i .. "]" return end
          end
        end
      end
    end
  end)
  return found
end

-- Its anchors, each with the frame it hangs on by name.
function Inspect.Points(obj)
  local out = {}
  local n = Get(obj, "GetNumPoints") or 0
  for i = 1, math.min(n, 12) do
    local point, rel, relPoint, x, y = Get(obj, "GetPoint", i)
    if point then
      out[#out + 1] = { point = point, relativeTo = NameOf(rel, obj), relativePoint = relPoint, x = Num(x), y = Num(y) }
    end
  end
  return out
end

-- The scale of a frame or region against UIParent's.
local function Scale(obj)
  local es = Get(obj, "GetEffectiveScale") or Get(Get(obj, "GetParent"), "GetEffectiveScale") or 1
  local base = Get(UIParent, "GetEffectiveScale") or 1
  if type(es) ~= "number" or type(base) ~= "number" or base == 0 then return 1 end
  return es / base
end

-- Where it is on the screen: x, y from UIParent's top left (y down), w, h;
-- nil when the game hasn't placed it.
function Inspect.Rect(obj)
  local l, b, w, h = Get(obj, "GetRect")
  if type(l) ~= "number" or type(b) ~= "number" then return nil end
  local s = Scale(obj)
  local top = Get(UIParent, "GetHeight") or 0
  return { x = Num(l * s), y = Num(top - (b + h) * s), w = Num(w * s), h = Num(h * s) }
end

-- A font object's look: file, size, flags, colour, shadow, spacing.
function Inspect.FontInfo(font)
  if not IsObject(font) and type(font) ~= "table" then return nil end
  local out = {}
  local file, size, flags = Get(font, "GetFont")
  out.file, out.size, out.flags = file, Num(size), flags
  out.color = Color(Get(font, "GetTextColor"))
  out.shadowColor = Color(Get(font, "GetShadowColor"))
  local sx, sy = Get(font, "GetShadowOffset")
  if sx then out.shadowOffset = { x = Num(sx), y = Num(sy) } end
  out.spacing = Num(Get(font, "GetSpacing"))
  out.justifyH = Get(font, "GetJustifyH")
  out.justifyV = Get(font, "GetJustifyV")
  return out
end

-- What a font string shows and how wide it is.
local function DescribeFontString(fs, d)
  d.text = Text(Get(fs, "GetText"))
  local fo = Get(fs, "GetFontObject")
  d.fontObject = fo and Get(fo, "GetName") or nil
  local file, size, flags = Get(fs, "GetFont")
  d.font = { file = file, size = Num(size), flags = flags }
  d.color = Color(Get(fs, "GetTextColor"))
  d.justifyH = Get(fs, "GetJustifyH")
  d.stringWidth = Num(Get(fs, "GetStringWidth"))
  d.unboundedWidth = Num(Get(fs, "GetUnboundedStringWidth"))
  d.stringHeight = Num(Get(fs, "GetStringHeight"))
end

local function DescribeTexture(t, d)
  d.atlas = Get(t, "GetAtlas")
  d.fileId = Get(t, "GetTextureFileID")
  local file = Get(t, "GetTexture")
  if type(file) == "string" or type(file) == "number" then d.file = file end
  local tc = { Get(t, "GetTexCoord") }
  if #tc >= 4 then
    for i = 1, #tc do tc[i] = Num(tc[i]) end
    d.texCoord = tc
  end
  d.vertexColor = Color(Get(t, "GetVertexColor"))
end

-- A frame or region as a table. depth: how many levels of child frames to
-- describe (regions of a described frame are always listed). budget: a
-- shared { left = n } so one answer stays small.
function Inspect.Describe(obj, depth, budget, parent)
  budget = budget or { left = MAX_NODES }
  budget.left = budget.left - 1
  local d = {}
  d.type = Get(obj, "GetObjectType")
  local name = Get(obj, "GetName")
  if type(name) == "string" then d.name = name end
  d.key = Inspect.KeyIn(parent or Get(obj, "GetParent"), obj)
  if Get(obj, "IsForbidden") then d.forbidden = true return d end
  local w, h = Get(obj, "GetSize")
  d.size = { w = Num(w), h = Num(h) }
  d.rect = Inspect.Rect(obj)
  d.shown = Get(obj, "IsShown") and true or false
  d.visible = Get(obj, "IsVisible") and true or false
  d.alpha = Num(Get(obj, "GetAlpha"))
  d.points = Inspect.Points(obj)
  d.layer = Get(obj, "GetDrawLayer")

  if d.type == "FontString" then
    DescribeFontString(obj, d)
    return d
  elseif d.type == "Texture" or d.type == "MaskTexture" or d.type == "Line" then
    DescribeTexture(obj, d)
    return d
  end

  d.scale = Num(Get(obj, "GetScale"))
  d.strata = Get(obj, "GetFrameStrata")
  d.level = Get(obj, "GetFrameLevel")
  d.protected = Get(obj, "IsProtected") and true or nil
  d.mouse = Get(obj, "IsMouseEnabled") and true or nil
  if d.type == "Button" or d.type == "CheckButton" or d.type == "EditBox" then
    d.text = Text(Get(obj, "GetText"))
  end
  if d.type == "CheckButton" then d.checked = Get(obj, "GetChecked") and true or false end
  if type(Get(obj, "GetTitleText")) == "table" then
    d.title = Text(Get(Get(obj, "GetTitleText"), "GetText"))
  end

  -- its regions: textures and font strings
  local regions = Oracle.Pack(Get(obj, "GetRegions"))
  if regions.n > 0 then
    d.regions = {}
    for i = 1, math.min(regions.n, MAX_KIDS) do
      local r = regions[i]
      if IsObject(r) and budget.left > 0 then
        d.regions[#d.regions + 1] = Inspect.Describe(r, 0, budget, obj)
      end
    end
    if regions.n > MAX_KIDS or budget.left <= 0 then d.regionsCut = regions.n end
  end

  -- its child frames: described down to depth, else only counted and named
  local kids = Oracle.Pack(Get(obj, "GetChildren"))
  d.childCount = kids.n
  if kids.n > 0 then
    d.children = {}
    for i = 1, math.min(kids.n, MAX_KIDS) do
      local c = kids[i]
      if IsObject(c) then
        if depth > 0 and budget.left > 0 then
          d.children[#d.children + 1] = Inspect.Describe(c, depth - 1, budget, obj)
        else
          d.children[#d.children + 1] = { type = Get(c, "GetObjectType"), name = Get(c, "GetName"), key = Inspect.KeyIn(obj, c) }
        end
      end
    end
    if kids.n > MAX_KIDS or budget.left <= 0 then d.childrenCut = kids.n end
  end

  -- named tab lists the designer cares about (.Tabs)
  local okTabs, tabs = pcall(function() return obj.Tabs end)
  if okTabs and type(tabs) == "table" and not IsObject(tabs) then
    d.tabs = {}
    for i, t in ipairs(tabs) do
      if i > 20 then break end
      d.tabs[i] = { name = Get(t, "GetName"), text = Text(Get(t, "GetText")), rect = Inspect.Rect(t), shown = Get(t, "IsShown") and true or false }
    end
  end
  return d
end

-- What the designer compares a layout's frame with: its place, whether it's
-- shown, and its text and the text's width.
function Inspect.Measure(obj)
  local m = { type = Get(obj, "GetObjectType") }
  m.rect = Inspect.Rect(obj)
  m.shown = Get(obj, "IsShown") and true or false
  m.visible = Get(obj, "IsVisible") and true or false
  local fs
  if m.type == "FontString" then
    fs = obj
  elseif m.type == "Button" or m.type == "CheckButton" then
    fs = Get(obj, "GetFontString")
    m.text = Text(Get(obj, "GetText"))
  elseif m.type == "EditBox" then
    m.text = Text(Get(obj, "GetText"))
  end
  if IsObject(fs) then
    m.text = Text(Get(fs, "GetText"))
    m.font = Get(Get(fs, "GetFontObject"), "GetName")
    m.textWidth = Num(Get(fs, "GetStringWidth"))
    m.textHeight = Num(Get(fs, "GetStringHeight"))
  end
  return m
end

-- One hidden font string, to measure texts in a font.
local measurer
local function Measurer()
  if not measurer then
    local holder = CreateFrame("Frame", nil, UIParent)
    holder:SetSize(1, 1)
    holder:SetPoint("TOPLEFT", UIParent, "TOPLEFT", 0, 0)
    holder:SetAlpha(0)
    measurer = holder:CreateFontString(nil, "ARTWORK")
    measurer:SetPoint("TOPLEFT", holder, "TOPLEFT", 0, 0)
  end
  return measurer
end

-- The widths and heights of texts in a font object.
function Inspect.MeasureTexts(font, texts)
  local fs = Measurer()
  fs:SetFontObject(font)
  local out = {}
  for i, t in ipairs(texts) do
    if i > 200 then break end
    if type(t) == "string" then
      fs:SetText(t)
      out[#out + 1] = {
        text = Text(t),
        w = Num(Get(fs, "GetUnboundedStringWidth") or Get(fs, "GetStringWidth")),
        h = Num(Get(fs, "GetStringHeight")),
      }
    end
  end
  fs:SetText("")
  return out
end
