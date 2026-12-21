-- Handlers for the AHTab layout (AHTab.layout.json). This file is yours:
-- WoW UI Designer only adds stubs for new handlers at its end and never changes the rest.
local _, ns = ...
ns.AHTabHandlers = ns.AHTabHandlers or {}
local H = ns.AHTabHandlers

-- auctionHouse OnAttached
-- The tab, the grip and the status line exist now (f.myTab, f.grip, ...).
function H.OnAuctionHouseReady(self)
end

-- grip OnResized
function H.OnAuctionHouseResized(self, width, height)
end

-- myTab OnTabSelected
-- Fill the page when it's shown.
function H.OnMyTabSelected(self, index, page)
end

-- itemList OnRowUpdate
function H.OnItemRowUpdate(self, row, data, index)
end

-- btnScan OnClick
function H.OnScanClick(self, button, down)
end
