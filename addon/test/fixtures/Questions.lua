-- Written by WoW UI Designer: questions for Oracle, answered at the next /reload.
-- Plain data only. Don't edit: ask through the designer (oracle_ask).
local _, Oracle = ...
Oracle.questions = {
  stamp = 1797885885,
  list = {
    { type = "frame", name = "CharacterFrame", depth = 1, id = "frame:CharacterFrame" },
    { type = "frame", name = "AuctionHouseFrame", addon = "Blizzard_AuctionHouseUI", depth = 1, id = "frame:AuctionHouseFrame" },
    { type = "frame", name = "NoSuchFrame", id = "frame:NoSuchFrame" },
    { type = "template", template = "UIPanelButtonTemplate", frameType = "Button", id = "template:UIPanelButtonTemplate:Button" },
    {
      type = "font",
      font = "GameFontNormal",
      texts = {
        "Save",
        "Auction House",
      },
      id = "font:GameFontNormal",
    },
    {
      type = "global",
      names = {
        "EventUtil.ContinueOnAddOnLoaded",
        "NoSuch.Thing",
        "UISpecialFrames",
      },
      id = "global:baaa4cf8",
    },
    {
      type = "atlas",
      names = {
        "auctionhouse-nav-button",
        "nope",
      },
      id = "atlas:1c74618e",
    },
    {
      type = "texture",
      id = "texture:slots",
      paths = {
        "Interface\\PaperDoll\\UI-PaperDoll-Slot-Head",
        "Interface\\Nope\\Missing",
      },
    },
    {
      type = "object",
      id = "object:model",
      frameType = "PlayerModel",
      names = {
        "SetUnit",
        "NoSuchMethod",
      },
    },
    { type = "layout", id = "layout:Check", layout = "Check", root = "window", screenshot = true, hash = "57be0174dbbf" },
  },
}
