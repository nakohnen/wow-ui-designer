-- Oracle: answers WoW UI Designer's questions about the game.
--
-- The designer draws a look-alike of the game and writes Lua for it, but
-- many facts can only be read in the game: how big a window is, which
-- parts it has, how wide a text is in a font, whether a function exists on
-- this client. So the designer asks, through files (an addon has no other
-- way out):
--
--   1. It writes its questions into Questions.lua in this folder (and the
--      layouts it wants measured into Previews.lua). The game reads an
--      addon's Lua files again at each /reload (the TOC only at start, so
--      both names are fixed in it).
--   2. Oracle answers them after loading, into ORACLE_DB: a fresh table per
--      run, with the question ids and the run's time.
--   3. The game writes ORACLE_DB to SavedVariables/Oracle.lua at the next
--      /reload or logout, and the designer reads it there.
--
-- So the loop is: the designer asks, /reload (Oracle answers), /reload
-- again (the game saves the answers).
--
-- Only a fixed set of question types is answered (Answer.lua): frame,
-- template, font, global, atlas, texture, object, layout, screenshot. Nothing in a question
-- is ever run as code, so whoever writes Questions.lua can't run Lua in the
-- game through Oracle. Previews.lua is code: the designer's generated
-- layout files, the same code an addon of yours would ship, built only when
-- a layout question names it.
--
-- The answers hold no character, account, guild or realm names: every text
-- read from the game goes through Scrub, which puts "<name>" in their place.

local addonName, Oracle = ...

Oracle.VERSION = "0.1.0-dev"
Oracle.Answer = Oracle.Answer or {}   -- question type -> { fn, async }, filled by Answer.lua

local PREFIX = "|cff66ccffOracle|r: "

function Oracle.Print(msg)
  print(PREFIX .. tostring(msg))
end

---------------------------------------------------------------------------
-- small helpers

-- A number rounded to 1/1000 (the game's sizes come with float noise).
function Oracle.Num(v)
  if type(v) ~= "number" then return nil end
  if v ~= v or v == math.huge or v == -math.huge then return nil end
  return math.floor(v * 1000 + 0.5) / 1000
end

-- The game hides some values from addons ("secret" values on this engine);
-- they can't be read or compared, so they're answered as "<secret>".
function Oracle.IsSecret(v)
  if issecretvalue then
    local ok, secret = pcall(issecretvalue, v)
    return not ok or secret and true or false
  end
  return false
end

-- Packs the values of a call with their count (nils included).
local function Pack(...) return { n = select("#", ...), ... } end
Oracle.Pack = Pack

-- obj:method(...) when obj has that method and the call works; else nothing.
function Oracle.Get(obj, method, ...)
  if obj == nil then return nil end
  local okIndex, fn = pcall(function() return obj[method] end)
  if not okIndex or type(fn) ~= "function" then return nil end
  local r = Pack(pcall(fn, obj, ...))
  if not r[1] then return nil end
  for i = 2, r.n do
    if Oracle.IsSecret(r[i]) then r[i] = "<secret>" end
  end
  return unpack(r, 2, r.n)
end

-- The value at a dotted path from _G ("EventUtil.ContinueOnAddOnLoaded"),
-- or nil. Only plain indexing; nothing is called.
function Oracle.Lookup(path)
  local v = _G
  for part in string.gmatch(path, "[^%.]+") do
    if type(v) ~= "table" then return nil end
    local ok, nextV = pcall(function() return v[part] end)
    if not ok then return nil end
    v = nextV
  end
  return v
end

---------------------------------------------------------------------------
-- keeping names out of the answers

-- The names that must not get into the answers: the character's (on this
-- client a name has two parts, "First" and "Surname"), the realm's, the
-- guild's, the Battle.net tag, and the players around: group, target,
-- friends, guild members. Collected at the start of each run.
function Oracle.CollectPrivate()
  local seen, list = {}, {}
  local function Add(s)
    if type(s) ~= "string" or Oracle.IsSecret(s) then return end
    s = s:gsub("^%s+", ""):gsub("%s+$", "")
    if #s < 2 or seen[s] then return end
    seen[s] = true
    list[#list + 1] = s
    local short = s:match("^([^%-]+)%-") -- "Name-Realm"
    if short then Add(short) end
    local first, last = s:match("^(%S+)%s+(%S+)$") -- "First Surname"
    if first then Add(first); Add(last) end
  end
  local function AddUnit(unit)
    local okP, isPlayer = pcall(UnitIsPlayer or function() return false end, unit)
    if unit ~= "player" and not (okP and isPlayer) then return end
    local ok, a, b = pcall(UnitName, unit)
    if not ok then return end
    Add(a); Add(b)
    if type(a) == "string" and type(b) == "string" and b ~= "" then Add(a .. " " .. b); Add(a .. "-" .. b) end
  end
  if UnitName then
    AddUnit("player")
    AddUnit("target"); AddUnit("focus"); AddUnit("mouseover")
    for i = 1, 4 do AddUnit("party" .. i) end
    for i = 1, 40 do AddUnit("raid" .. i) end
  end
  if UnitFullName then
    local ok, a, b = pcall(UnitFullName, "player")
    if ok then Add(a); Add(b) end
  end
  if GetRealmName then Add((select(2, pcall(GetRealmName)))) end
  if GetNormalizedRealmName then Add((select(2, pcall(GetNormalizedRealmName)))) end
  if GetGuildInfo then Add((select(2, pcall(GetGuildInfo, "player")))) end
  if BNGetInfo then
    local ok, _, tag = pcall(BNGetInfo)
    if ok and type(tag) == "string" then Add(tag); Add(tag:match("^([^#]+)")) end
  end
  if C_FriendList and C_FriendList.GetNumFriends then
    local ok, n = pcall(C_FriendList.GetNumFriends)
    for i = 1, (ok and tonumber(n) or 0) do
      local okI, info = pcall(C_FriendList.GetFriendInfoByIndex, i)
      if okI and type(info) == "table" then Add(info.name) end
    end
  end
  if GetNumGuildMembers and GetGuildRosterInfo then
    local ok, n = pcall(GetNumGuildMembers)
    for i = 1, math.min(ok and tonumber(n) or 0, 1000) do
      Add((select(2, pcall(GetGuildRosterInfo, i))))
    end
  end
  -- longest first, so "First Surname" goes before "First"
  table.sort(list, function(a, b) return #a > #b end)
  Oracle.private = list
  return list
end

-- A text with every private name replaced by "<name>" (plain matching, no
-- patterns), and the game's protected |K...|k strings taken out.
function Oracle.ScrubText(s)
  if type(s) ~= "string" then return s end
  s = s:gsub("|K.-|k", "<name>")
  for _, name in ipairs(Oracle.private or {}) do
    local from = 1
    while true do
      local a, b = string.find(s, name, from, true)
      if not a then break end
      s = s:sub(1, a - 1) .. "<name>" .. s:sub(b + 1)
      from = a + 6
    end
  end
  return s
end

-- A copy of an answer with every string (keys too) scrubbed.
function Oracle.Scrub(v, depth)
  depth = depth or 0
  if type(v) == "string" then return Oracle.ScrubText(v) end
  if type(v) ~= "table" or depth > 30 then return v end
  local out = {}
  for k, x in pairs(v) do
    out[Oracle.Scrub(k, depth + 1)] = Oracle.Scrub(x, depth + 1)
  end
  return out
end

---------------------------------------------------------------------------
-- the client

-- What the designer needs to know about this client and screen (nothing personal).
function Oracle.ClientInfo()
  local info = {}
  if GetBuildInfo then
    local ok, version, build, date, interface = pcall(GetBuildInfo)
    if ok then
      info.version, info.build, info.buildDate, info.interface = version, build, date, interface
    end
  end
  if GetLocale then info.locale = (select(2, pcall(GetLocale))) end
  if UIParent then
    info.screen = { w = Oracle.Num(Oracle.Get(UIParent, "GetWidth")), h = Oracle.Num(Oracle.Get(UIParent, "GetHeight")) }
    info.uiScale = Oracle.Num(Oracle.Get(UIParent, "GetEffectiveScale"))
  end
  if GetPhysicalScreenSize then
    local ok, w, h = pcall(GetPhysicalScreenSize)
    if ok then info.physical = { w = w, h = h } end
  end
  return info
end

---------------------------------------------------------------------------
-- running the questions

local ID_PATTERN = "^[%w_%.:%-]+$"

-- The questions from Questions.lua that look right; the others are
-- answered with an error straight away.
local function ValidQuestions(run)
  local qs = Oracle.questions
  local list, seen = {}, {}
  if type(qs) ~= "table" or type(qs.list) ~= "table" then return list end
  for i, q in ipairs(qs.list) do
    local id = type(q) == "table" and q.id
    if type(id) ~= "string" or #id > 64 or not id:match(ID_PATTERN) then
      run.answers["#" .. i] = { error = "a question without a proper id (letters, digits, _ . : -)" }
    elseif seen[id] then
      run.answers[id] = { error = "the id is used twice" }
    elseif not Oracle.Answer[q.type] then
      seen[id] = true
      run.answers[id] = { id = id, type = tostring(q.type), error = "unknown question type " .. tostring(q.type) }
    else
      seen[id] = true
      list[#list + 1] = q
    end
  end
  return list
end

local running        -- the run in progress
local resumeAfterCombat -- what to do once combat ends

-- Counts the run's answers and errors.
function Oracle.Counts(run)
  local n, errors = 0, 0
  for _, a in pairs(run and run.answers or {}) do
    n = n + 1
    if type(a) == "table" and a.error then errors = errors + 1 end
  end
  return n, errors
end

local function Finish(run)
  run.state = "done"
  run.finishedAt = time()
  running = nil
  local n, errors = Oracle.Counts(run)
  Oracle.Print(string.format("answered %d question%s%s. /reload once more so the game saves them for the designer.",
    n, n == 1 and "" or "s", errors > 0 and string.format(" (%d with errors)", errors) or ""))
  if Oracle.Refresh then Oracle.Refresh() end
end

-- Stores one answer, scrubbed, with its question's id and type.
local function Store(run, q, ans)
  if type(ans) ~= "table" then ans = { value = ans } end
  ans.id, ans.type = q.id, q.type
  if q.hash ~= nil then ans.hash = q.hash end
  ans.at = time()
  run.answers[q.id] = Oracle.Scrub(ans)
end

-- Answers the questions one by one. A question that fails is answered with
-- its error and the others go on. Answers wait while in combat (frames
-- can't be shown or made then, and the game is busy).
function Oracle.Run(why)
  if running then Oracle.Print("already answering, one moment.") return end
  if InCombatLockdown and InCombatLockdown() then
    resumeAfterCombat = function() Oracle.Run(why) end
    Oracle.Print("in combat: the questions get answered when it ends.")
    return
  end
  ORACLE_DB = ORACLE_DB or {}
  local run = {
    at = time(),
    stamp = type(Oracle.questions) == "table" and Oracle.questions.stamp or nil,
    state = "running",
    oracle = Oracle.VERSION,
    client = Oracle.ClientInfo(),
    answers = {},
  }
  ORACLE_DB.version = 1
  ORACLE_DB.run = run -- a fresh table each run
  running = run
  Oracle.CollectPrivate()
  local list = ValidQuestions(run)
  run.asked = #list
  local i = 0

  local Step
  Step = function()
    while true do
      if running ~= run then return end -- a newer run took over
      if InCombatLockdown and InCombatLockdown() then
        resumeAfterCombat = Step
        Oracle.Print("in combat: the rest waits until it ends.")
        return
      end
      i = i + 1
      local q = list[i]
      if not q then return Finish(run) end
      local handler = Oracle.Answer[q.type]
      if handler.async then
        -- answers later through done(answer); once, or after a time-out
        local answered = false
        local function Done(ans)
          if answered then return end
          answered = true
          Store(run, q, ans)
          C_Timer.After(0, Step)
        end
        local ok, err = pcall(handler.fn, q, Done)
        if not ok then
          Done({ error = tostring(err) })
        else
          C_Timer.After(handler.timeout or 15, function() Done({ error = "no answer in time" }) end)
        end
        return
      end
      local ok, ans = pcall(handler.fn, q)
      Store(run, q, ok and ans or { error = tostring(ans) })
    end
  end
  Step()
end

function Oracle.IsRunning() return running ~= nil end

---------------------------------------------------------------------------
-- events and the slash command

local events = CreateFrame("Frame")
events:RegisterEvent("ADDON_LOADED")
events:RegisterEvent("PLAYER_LOGIN")
events:RegisterEvent("PLAYER_REGEN_ENABLED")
events:SetScript("OnEvent", function(_, event, arg1)
  if event == "ADDON_LOADED" and arg1 == addonName then
    ORACLE_DB = type(ORACLE_DB) == "table" and ORACLE_DB or {}
  elseif event == "PLAYER_LOGIN" then
    -- a moment after login, so the game's windows are made
    C_Timer.After(1, function() Oracle.AutoRun() end)
  elseif event == "PLAYER_REGEN_ENABLED" and resumeAfterCombat then
    local fn = resumeAfterCombat
    resumeAfterCombat = nil
    fn()
  end
end)

-- After a /reload: answer the questions unless the saved answers are
-- already for this very set (then the game has saved them; nothing to do).
function Oracle.AutoRun()
  local qs = Oracle.questions
  if type(qs) ~= "table" or type(qs.list) ~= "table" or #qs.list == 0 then return end
  local last = ORACLE_DB and ORACLE_DB.run
  if last and last.state == "done" and qs.stamp and last.stamp == qs.stamp then
    Oracle.Print("the answers to the designer's questions are saved. /oracle run answers them again.")
    return
  end
  Oracle.Run("load")
end

SLASH_ORACLE1 = "/oracle"
SlashCmdList.ORACLE = function(msg)
  msg = (msg or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  if msg == "run" then
    Oracle.Run("command")
  elseif msg == "hide" then
    if Oracle.HidePreviews then Oracle.HidePreviews() end
  elseif msg == "help" then
    Oracle.Print("/oracle: the window. /oracle run: answer the questions now. /oracle hide: hide the layouts built for checking.")
  else
    if Oracle.Toggle then Oracle.Toggle() end
  end
end
