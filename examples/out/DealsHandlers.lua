-- Handlers for the Deals layout (Deals.layout.json). This file is yours:
-- WoW UI Designer only adds stubs for new handlers at its end and never changes the rest.
local _, ns = ...
ns.DealsHandlers = ns.DealsHandlers or {}
local H = ns.DealsHandlers

-- deals OnRowClick
function H.OnDealClick(self, row, data, index, button)
end

-- deals OnRowEnter
-- Show the item tooltip (GameTooltip:SetHyperlink).
function H.OnDealEnter(self, row, data, index)
end

-- deals OnSortChanged
function H.OnDealsSorted(self, column, descending)
end

-- graph builder
-- Draws into the frame (f: the layout's frames by id).
function H.DrawGraph(frame, f)
end

-- graph OnSizeChanged
function H.OnGraphResized(self, width, height)
end
