-- Oracle's tests: runs the addon in plain Lua 5.1 against the frame mock
-- (uimock.lua, a copy of the core's with Oracle's additions), answers the
-- questions in a folder, checks the answers, and writes ORACLE_DB the way
-- the game writes SavedVariables/Oracle.lua.
--
--   lua5.1 addon/test/oracle_test.lua [questions folder] [answers file]
--
-- The folder holds Questions.lua and Previews.lua as the designer writes
-- them (default: addon/test/fixtures). Exits with 1 when a check fails.

local here = (arg and arg[0] or ""):match("^(.*)/[^/]*$") or "."
package.path = here .. "/?.lua;" .. package.path
local addonDir = here .. "/../Oracle"
local questionsDir = arg[1] or (here .. "/fixtures")
local outFile = arg[2]

local failures = 0
local function Check(cond, what)
  if not cond then
    failures = failures + 1
    io.stderr:write("FAIL " .. what .. "\n")
  end
end

---------------------------------------------------------------------------
-- writing a table the way the game writes saved variables

local function Quote(s)
  return '"' .. s:gsub('\\', '\\\\'):gsub('"', '\\"'):gsub("\n", "\\n"):gsub("\r", "\\r") .. '"'
end

local function Value(v, indent, out)
  local t = type(v)
  if t == "string" then out[#out + 1] = Quote(v)
  elseif t == "number" then out[#out + 1] = (v == math.floor(v) and math.abs(v) < 1e15) and string.format("%d", v) or string.format("%.14g", v)
  elseif t == "boolean" then out[#out + 1] = tostring(v)
  elseif t == "table" then
    out[#out + 1] = "{\n"
    local n = #v
    for i = 1, n do
      out[#out + 1] = indent .. "\t"
      Value(v[i], indent .. "\t", out)
      out[#out + 1] = ", -- [" .. i .. "]\n"
    end
    local keys = {}
    for k in pairs(v) do
      if not (type(k) == "number" and k >= 1 and k <= n and k == math.floor(k)) then keys[#keys + 1] = k end
    end
    table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
    for _, k in ipairs(keys) do
      out[#out + 1] = indent .. "\t["
      Value(k, indent .. "\t", out)
      out[#out + 1] = "] = "
      Value(v[k], indent .. "\t", out)
      out[#out + 1] = ",\n"
    end
    out[#out + 1] = indent .. "}"
  else
    out[#out + 1] = "nil"
  end
end

local function SavedVariables(name, v)
  local out = { "\n", name, " = " }
  Value(v, "", out)
  out[#out + 1] = "\n"
  return table.concat(out)
end

---------------------------------------------------------------------------
-- the game, mocked

local M = require("uimock")
M.Install()
M.InstallGame()
M.InstallOracleGlobals()
-- the character window's title shows the character's name: it must not get out
CharacterFrame:SetTitle("Testfirst Testsurname")
local tex = CharacterFrame:CreateTexture(nil, "BACKGROUND")
tex:SetAtlas("UI-Frame-Portrait")
tex:SetAllPoints(CharacterFrame)

local ns = {}
local function Load(file, optional)
  local chunk, err = loadfile(file)
  if not chunk then
    if optional and tostring(err):find("No such file") then return end
    error(err)
  end
  chunk("Oracle", ns)
end
for _, f in ipairs({ "Core.lua", "Inspect.lua", "Answer.lua", "Window.lua" }) do Load(addonDir .. "/" .. f) end
Load(questionsDir .. "/Questions.lua", true)
Load(questionsDir .. "/Previews.lua", true)

-- what the game does at load and login
M.FireEvent("ADDON_LOADED", "Oracle")
Check(type(ORACLE_DB) == "table", "ORACLE_DB is made at load")
M.combat = true
M.FireEvent("PLAYER_LOGIN")
M.RunTimers()
Check(ORACLE_DB.run == nil, "nothing is answered in combat")
M.combat = false
M.FireEvent("PLAYER_REGEN_ENABLED")
M.RunTimers()

local run = ORACLE_DB.run or { answers = {} }
Check(ORACLE_DB.run ~= nil, "a run after combat")
Check(run.state == "done", "the run is done")
local questions = ns.questions and ns.questions.list or {}
Check(run.stamp == (ns.questions and ns.questions.stamp), "the run carries the questions' stamp")
for _, q in ipairs(questions) do
  local a = run.answers[q.id]
  Check(a ~= nil, "an answer for " .. q.id)
  if a and a.error then Check(false, q.id .. " answered without error: " .. tostring(a.error)) end
end

-- the window and the slash command don't fail
SlashCmdList.ORACLE("")
Check(OracleWindow and OracleWindow:IsShown(), "/oracle shows the window")
SlashCmdList.ORACLE("hide")

-- a second load of the same questions leaves the saved answers alone
local before = ORACLE_DB.run
ns.AutoRun()
Check(ORACLE_DB.run == before, "the same questions aren't answered again at the next load")

-- no names in the answers
local text = SavedVariables("ORACLE_DB", ORACLE_DB)
for _, name in ipairs({ "Testfirst", "Testsurname", "Testrealm", "Test Guild Name", "Tagname" }) do
  Check(not text:find(name, 1, true), "no " .. name .. " in the answers")
end

if outFile then
  local fh = assert(io.open(outFile, "w"))
  fh:write(text)
  fh:close()
end

for _, line in ipairs(M.printed) do io.stdout:write("PRINT ", line, "\n") end
if failures > 0 then
  io.stderr:write(failures .. " check(s) failed\n")
  os.exit(1)
end
print("OK " .. #questions .. " questions answered")
