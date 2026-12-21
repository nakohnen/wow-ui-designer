-- Handlers for the Settings layout (Settings.layout.json). This file is yours:
-- WoW UI Designer only adds stubs for new handlers at its end and never changes the rest.
local _, ns = ...
ns.SettingsHandlers = ns.SettingsHandlers or {}
local H = ns.SettingsHandlers

-- window OnShow
-- Fill the boxes from the saved settings.
function H.OnWindowShow(self)
end

-- tabs OnTabSelected
function H.OnTabSelected(self, index, page)
end

-- chkSounds OnClick
function H.OnSoundsClick(self, button, down)
end

-- chkMinimap OnClick
function H.OnMinimapClick(self, button, down)
end

-- editNote OnEnterPressed
function H.OnNoteEntered(self)
end

-- sliderScale OnValueChanged
function H.OnScaleChanged(self, value, userInput)
end

-- ddSort OnSelect
function H.OnSortSelected(self, value, text)
end

-- list OnRowClick
function H.OnItemClick(self, row, data, index, button)
end

-- list OnRowUpdate
-- row.text shows the item; set more here.
function H.OnItemRowUpdate(self, row, data, index)
end

-- btnSave OnClick
function H.OnSaveClick(self, button, down)
end

-- btnCancel OnClick
function H.OnCancelClick(self, button, down)
end
