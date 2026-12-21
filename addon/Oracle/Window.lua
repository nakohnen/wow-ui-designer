-- Window: the small window /oracle shows: the questions waiting, the last
-- run, a Run button and a Save button (a /reload, which is when the game
-- writes the answers for the designer). Everything else goes to the chat.

local _, Oracle = ...

local win, body

local function Line(s) return s .. "\n" end

-- The window's text, from the questions and the last run.
function Oracle.StatusText()
  local out = ""
  local qs = Oracle.questions
  local list = type(qs) == "table" and type(qs.list) == "table" and qs.list or {}
  if #list == 0 then
    out = out .. Line("No questions from the designer.")
  else
    local asked = qs.stamp and date("%d %b %H:%M", qs.stamp) or "?"
    out = out .. Line(string.format("|cffffd100%d question%s|r, asked %s:", #list, #list == 1 and "" or "s", asked))
    for i, q in ipairs(list) do
      if i > 12 then out = out .. Line(string.format("  ... and %d more", #list - 12)) break end
      local what = type(q) == "table" and (q.name or q.template or q.font or q.layout or (type(q.names) == "table" and q.names[1])) or nil
      out = out .. Line(string.format("  %s  %s%s", tostring(type(q) == "table" and q.type), tostring(type(q) == "table" and q.id), what and ("  (" .. tostring(what) .. ")") or ""))
    end
  end
  out = out .. "\n"
  local run = ORACLE_DB and ORACLE_DB.run
  if not run then
    out = out .. Line("Not run yet.")
  else
    local n, errors = Oracle.Counts(run)
    local state = Oracle.IsRunning() and "answering..." or run.state
    out = out .. Line(string.format("|cffffd100Last run|r %s: %s, %d answer%s%s.", date("%d %b %H:%M", run.at), tostring(state),
      n, n == 1 and "" or "s", errors > 0 and string.format(", %d with errors", errors) or ""))
    if qs and qs.stamp and run.stamp ~= qs.stamp then
      out = out .. Line("|cffff8040Those answers are for older questions: press Run.|r")
    elseif run.state == "done" then
      out = out .. Line("Save to hand them to the designer (a /reload).")
    end
  end
  return out
end

local function Make()
  win = CreateFrame("Frame", "OracleWindow", UIParent, "BasicFrameTemplateWithInset")
  win:SetSize(360, 300)
  win:SetPoint("CENTER", UIParent, "CENTER", 0, 0)
  win:SetMovable(true)
  win:EnableMouse(true)
  win:RegisterForDrag("LeftButton")
  win:SetScript("OnDragStart", win.StartMoving)
  win:SetScript("OnDragStop", win.StopMovingOrSizing)
  win:SetClampedToScreen(true)
  table.insert(UISpecialFrames, "OracleWindow") -- Escape closes it
  if win.SetTitle then win:SetTitle("Oracle") end

  body = win:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
  body:SetPoint("TOPLEFT", win, "TOPLEFT", 14, -34)
  body:SetPoint("BOTTOMRIGHT", win, "BOTTOMRIGHT", -14, 44)
  body:SetJustifyH("LEFT")
  body:SetJustifyV("TOP")

  local run = CreateFrame("Button", nil, win, "UIPanelButtonTemplate")
  run:SetSize(100, 22)
  run:SetPoint("BOTTOMLEFT", win, "BOTTOMLEFT", 14, 12)
  run:SetText("Run")
  run:SetScript("OnClick", function() Oracle.Run("button") end)

  local save = CreateFrame("Button", nil, win, "UIPanelButtonTemplate")
  save:SetSize(120, 22)
  save:SetPoint("BOTTOMRIGHT", win, "BOTTOMRIGHT", -14, 12)
  save:SetText("Save (reload)")
  save:SetScript("OnClick", function() ReloadUI() end)

  win:SetScript("OnShow", function() Oracle.Refresh() end)
end

function Oracle.Refresh()
  if win and body and win:IsShown() then body:SetText(Oracle.StatusText()) end
end

function Oracle.Toggle()
  if not win then Make() win:Show() Oracle.Refresh() return end
  if win:IsShown() then win:Hide() else win:Show() end
end
