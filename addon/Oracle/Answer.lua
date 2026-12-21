-- Answer: one function per question type. Each takes the question (a
-- plain table from Questions.lua) and returns its answer as a plain table;
-- the async ones (layout, screenshot) hand it to done() when ready. Core
-- catches errors, stamps the answer with the question's id and scrubs
-- names out of it.
--
-- The types (fields the designer may give):
--   frame      name, addon?, depth?, show?   a global frame, after loading
--                                            its load-on-demand addon
--   template   template, frameType?, depth?  a frame made from a template,
--                                            off-screen, then hidden
--   font       font, texts?                  a font object and the widths
--                                            of texts in it
--   global     names                         whether names exist, and their type
--   atlas      names                         C_Texture.GetAtlasInfo for each
--   texture    paths                         whether texture files exist: each set
--                                            on a hidden texture, its file id read back
--   object     frameType, names              a frame of that type (made once,
--                                            hidden): which of the names are its methods
--   layout     layout, root, rootIsGame?, open?, delay?, keep?, screenshot?
--                                            builds a layout from Previews.lua
--                                            and measures its frames
--   screenshot delay?                        a screenshot of the screen now

local _, Oracle = ...

local Answer = Oracle.Answer
local Inspect = Oracle.Inspect
local Get, Num = Oracle.Get, Oracle.Num

local NAME = "^[%a_][%w_]*$"                    -- a Lua name
local PATH = "^[%a_][%w_]*[%w_%.]*$"           -- a dotted path of names
local FRAME_TYPES = { Frame = true, Button = true, CheckButton = true, EditBox = true, Slider = true,
                      StatusBar = true, ScrollFrame = true }

local function Need(cond, msg) if not cond then error(msg, 0) end end

local function Depth(q, default)
  local d = tonumber(q.depth) or default
  return math.max(0, math.min(4, math.floor(d)))
end

local function NameList(q, pattern)
  Need(type(q.names) == "table", "names: a list of names is needed")
  local out = {}
  for i, n in ipairs(q.names) do
    if i > 200 then break end
    Need(type(n) == "string" and #n <= 120 and n:match(pattern) and not n:find("%.%.") and n:sub(-1) ~= ".", "not a name: " .. tostring(n))
    out[#out + 1] = n
  end
  return out
end

local function IsLoaded(addon)
  if C_AddOns and C_AddOns.IsAddOnLoaded then return C_AddOns.IsAddOnLoaded(addon) and true or false end
  if IsAddOnLoaded then return IsAddOnLoaded(addon) and true or false end
  return false
end

-- Loads a (Blizzard) load-on-demand addon; returns whether it's loaded and why not.
local function LoadAddon(addon)
  Need(type(addon) == "string" and addon:match("^[%w_%-]+$"), "addon: not an addon name")
  if IsLoaded(addon) then return true end
  local load = (C_AddOns and C_AddOns.LoadAddOn) or LoadAddOn
  Need(load, "this client has no LoadAddOn")
  local ok, loaded, reason = pcall(load, addon)
  if not ok then return false, tostring(loaded) end
  return (loaded and true or IsLoaded(addon)), reason
end

-- Shows a game window the way the game does (ShowUIPanel when there is one).
local function Open(frame)
  if Get(frame, "IsShown") then return false end
  if ShowUIPanel then pcall(ShowUIPanel, frame) end
  if not Get(frame, "IsShown") then pcall(function() frame:Show() end) end
  return Get(frame, "IsShown") and true or false
end

local function Close(frame)
  if HideUIPanel then pcall(HideUIPanel, frame) end
  if Get(frame, "IsShown") then pcall(function() frame:Hide() end) end
end

---------------------------------------------------------------------------
-- frame: a global frame, as it is now

Answer.frame = { fn = function(q)
  Need(type(q.name) == "string" and q.name:match(NAME), "name: a global frame name is needed")
  local a = {}
  if q.addon then
    a.addonLoaded, a.addonReason = LoadAddon(q.addon)
  end
  local frame = _G[q.name]
  if not Inspect.IsObject(frame) then
    a.exists = false
    a.valueType = frame ~= nil and type(frame) or nil
    return a
  end
  a.exists = true
  local opened = q.show and Open(frame)
  a.description = Inspect.Describe(frame, Depth(q, 1))
  if opened then
    a.opened = true
    Close(frame)
  end
  return a
end }

---------------------------------------------------------------------------
-- template: a frame made from a template, off-screen

local made = {} -- "type|template" -> the frame made before (templates are made once per session)

Answer.template = { fn = function(q)
  Need(type(q.template) == "string" and q.template:match(NAME), "template: a template name is needed")
  local frameType = q.frameType or "Frame"
  Need(FRAME_TYPES[frameType], "frameType: one of Frame, Button, CheckButton, EditBox, Slider, StatusBar, ScrollFrame")
  local key = frameType .. "|" .. q.template
  local f = made[key]
  if not f then
    local ok, made1 = pcall(CreateFrame, frameType, nil, UIParent, q.template)
    if not ok then return { exists = false, error = "CreateFrame failed: " .. tostring(made1) } end
    f = made1
    made[key] = f
  end
  -- off-screen while it's looked at, so nothing flashes
  f:ClearAllPoints()
  f:SetPoint("TOPLEFT", UIParent, "TOPLEFT", -5000, 5000)
  f:Show()
  local a = { exists = true, frameType = frameType, description = Inspect.Describe(f, Depth(q, 2)) }
  -- its place off-screen means nothing; its size does
  a.description.rect = nil
  a.description.points = nil
  f:Hide()
  return a
end }

---------------------------------------------------------------------------
-- font: a font object and text widths in it (the designer's calibration)

Answer.font = { fn = function(q)
  Need(type(q.font) == "string" and q.font:match(NAME), "font: a font object's name is needed")
  local font = _G[q.font]
  if type(font) ~= "table" or not Get(font, "GetFont") then
    return { exists = false }
  end
  local a = { exists = true, info = Inspect.FontInfo(font) }
  if type(q.texts) == "table" then a.texts = Inspect.MeasureTexts(font, q.texts) end
  return a
end }

---------------------------------------------------------------------------
-- global: whether names exist on this client

Answer.global = { fn = function(q)
  local out = {}
  for _, name in ipairs(NameList(q, PATH)) do
    local v = Oracle.Lookup(name)
    local item = { name = name, type = type(v) }
    if Oracle.IsSecret(v) then
      item.type = "secret"
    elseif type(v) == "number" or type(v) == "boolean" then
      item.value = v
    elseif type(v) == "string" then
      item.value = v:sub(1, 200)
    elseif Inspect.IsObject(v) then
      item.objectType = Get(v, "GetObjectType")
    end
    out[#out + 1] = item
  end
  return { names = out }
end }

---------------------------------------------------------------------------
-- atlas: the game's atlas entries

Answer.atlas = { fn = function(q)
  local get = C_Texture and C_Texture.GetAtlasInfo
  Need(get, "this client has no C_Texture.GetAtlasInfo")
  local out = {}
  for _, name in ipairs(NameList(q, "^[%w_%-%.%s]+$")) do
    local ok, info = pcall(get, name)
    local item = { name = name, exists = ok and type(info) == "table" or false }
    if item.exists then
      for k, v in pairs(info) do
        if type(v) == "number" then item[k] = Num(v)
        elseif type(v) == "string" or type(v) == "boolean" then item[k] = v end
      end
    end
    out[#out + 1] = item
  end
  return { atlases = out }
end }

---------------------------------------------------------------------------
-- texture: whether texture files exist on this client. Each path is set on a
-- hidden texture and its file id read back: the game knows a file id only
-- for a file it has (a missing file gives nil or 0).

local probe

Answer.texture = { fn = function(q)
  Need(type(q.paths) == "table", "paths: a list of texture paths is needed")
  probe = probe or UIParent:CreateTexture(nil, "BACKGROUND")
  probe:Hide()
  local out = {}
  for i, path in ipairs(q.paths) do
    if i > 200 then break end
    Need(type(path) == "string" and #path <= 200 and path:match("^[%w_%-%.%s\\/]+$") ~= nil, "not a texture path: " .. tostring(path))
    local ok, set = pcall(probe.SetTexture, probe, path)
    local item = { path = path, set = ok and set ~= false or false }
    if not ok then item.error = tostring(set) end
    local id = Get(probe, "GetTextureFileID")
    item.fileId = type(id) == "number" and id or nil
    item.exists = item.fileId ~= nil and item.fileId ~= 0
    out[#out + 1] = item
    pcall(probe.SetTexture, probe, nil)
  end
  return { textures = out }
end }

---------------------------------------------------------------------------
-- object: which methods a frame type has on this client (a model's SetUnit,
-- ...). The frame is made once, without a template, and stays hidden.

local OBJECT_TYPES = { Frame = true, Button = true, CheckButton = true, EditBox = true, Slider = true,
                       StatusBar = true, ScrollFrame = true, Model = true, PlayerModel = true,
                       DressUpModel = true, CinematicModel = true, ModelScene = true, Cooldown = true,
                       GameTooltip = true }
local objects = {}

Answer.object = { fn = function(q)
  Need(type(q.frameType) == "string" and OBJECT_TYPES[q.frameType], "frameType: one of the frame types Oracle may make")
  local f = objects[q.frameType]
  if not f then
    local ok, made1 = pcall(CreateFrame, q.frameType, nil, UIParent)
    if not ok then return { exists = false, error = "CreateFrame failed: " .. tostring(made1) } end
    f = made1
    objects[q.frameType] = f
  end
  f:Hide()
  local out = {}
  for _, name in ipairs(NameList(q, NAME)) do
    local okIndex, fn = pcall(function() return f[name] end)
    -- (a frame that errors on an unknown key has no such method either)
    out[#out + 1] = { name = name, type = okIndex and type(fn) or "nil", indexError = not okIndex or nil }
  end
  return { exists = true, objectType = Get(f, "GetObjectType"), methods = out }
end }

---------------------------------------------------------------------------
-- screenshots

local shotWaiting
local shotEvents = CreateFrame("Frame")
shotEvents:RegisterEvent("SCREENSHOT_SUCCEEDED")
shotEvents:RegisterEvent("SCREENSHOT_FAILED")
shotEvents:SetScript("OnEvent", function(_, event)
  if shotWaiting then
    local fn = shotWaiting
    shotWaiting = nil
    fn(event == "SCREENSHOT_SUCCEEDED")
  end
end)

-- Takes a screenshot and calls after(info): whether it worked and when, so
-- the designer can find it in the Screenshots folder (named by local time).
local function TakeScreenshot(after)
  if type(Screenshot) ~= "function" then return after({ taken = false, error = "this client has no Screenshot()" }) end
  local at = time()
  local info = { at = at, localTime = date("%Y-%m-%d %H:%M:%S", at) }
  shotWaiting = function(ok)
    info.taken = ok
    after(info)
  end
  local ok, err = pcall(Screenshot)
  if not ok then
    shotWaiting = nil
    info.taken, info.error = false, tostring(err)
    return after(info)
  end
  C_Timer.After(5, function()
    if shotWaiting then
      shotWaiting = nil
      info.taken, info.error = false, "no word from the game in 5 s"
      after(info)
    end
  end)
end

Answer.screenshot = { async = true, timeout = 20, fn = function(q, done)
  local delay = math.max(0, math.min(10, tonumber(q.delay) or 0))
  C_Timer.After(delay, function() TakeScreenshot(function(info) done({ screenshot = info }) end) end)
end }

---------------------------------------------------------------------------
-- layout: build a generated layout from Previews.lua and measure it

local built = {} -- layout name -> { hash, f, root, rootIsGame }

-- Hides the layouts built for checking (their own windows; game windows they
-- were added to are closed).
function Oracle.HidePreviews()
  for _, b in pairs(built) do
    local root = b.f and b.f[b.root]
    if Inspect.IsObject(root) then
      if b.rootIsGame then Close(root) else pcall(function() root:Hide() end) end
    end
  end
end

-- Runs the generated file for a layout (once per version of it) and calls
-- its Create. Returns the frames table.
local function Build(q)
  local b = built[q.layout]
  if b and b.hash == q.hash then
    local root = b.f[b.root]
    if Inspect.IsObject(root) and not b.rootIsGame then root:Show() end
    return b.f, true
  end
  local previews = Oracle.previews
  Need(type(previews) == "table" and type(previews[q.layout]) == "function",
    "Previews.lua has no layout " .. q.layout .. " (the designer writes it with the question; /reload after it did)")
  local ns = {}
  previews[q.layout]("Oracle", ns) -- defines ns.Layouts[name]
  local L = ns.Layouts and ns.Layouts[q.layout]
  Need(type(L) == "table" and type(L.Create) == "function", "the preview defines no ns.Layouts." .. q.layout .. ".Create")
  local f = L.Create(UIParent, {})
  Need(type(f) == "table", "Create returned no frames")
  built[q.layout] = { hash = q.hash, f = f, root = q.root, rootIsGame = q.rootIsGame and true or false }
  return f, false
end

Answer.layout = { async = true, timeout = 30, fn = function(q, done)
  Need(type(q.layout) == "string" and q.layout:match(NAME), "layout: a layout name is needed")
  Need(type(q.root) == "string" and q.root:match(NAME), "root: the layout's root id is needed")
  local f, reused = Build(q)
  local a = { built = true, reused = reused or nil }
  local opened
  if type(q.open) == "string" then
    Need(q.open:match(NAME), "open: a global frame name")
    if type(q.openAddon) == "string" then a.addonLoaded = LoadAddon(q.openAddon) end
    local frame = _G[q.open]
    if Inspect.IsObject(frame) then
      opened = Open(frame) and frame
      a.opened = opened and true or false
    else
      a.opened = false
      a.openError = q.open .. " doesn't exist (yet)"
    end
  end
  local delay = math.max(0, math.min(10, tonumber(q.delay) or 0.5))
  C_Timer.After(delay, function()
    local ok, err = pcall(function()
      a.screen = { w = Num(Get(UIParent, "GetWidth")), h = Num(Get(UIParent, "GetHeight")) }
      a.frames = {}
      for id, o in pairs(f) do
        if type(id) == "string" and type(o) == "table" then
          -- a multi-line edit box is placed by its .box
          local okBox, box = pcall(function() return o.box end)
          local target = (okBox and Inspect.IsObject(box)) and box or o
          if Inspect.IsObject(target) then a.frames[id] = Inspect.Measure(target) end
        end
      end
    end)
    if not ok then a.error = tostring(err) end
    local function Finish()
      if not q.keep then
        local root = f[q.root]
        if opened then Close(opened)
        elseif Inspect.IsObject(root) and not q.rootIsGame then pcall(function() root:Hide() end) end
      end
      done(a)
    end
    if q.screenshot then
      TakeScreenshot(function(info) a.screenshot = info; Finish() end)
    else
      Finish()
    end
  end)
end }
