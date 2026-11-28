// With a message open in Fastmail, run in the Hammerspoon 2 console:
//   require("~/Code/hugoh/Fastmail2Todoist.spoon2/smoke.js")
// Todoist's quick add should open, pre-filled. Nothing is saved unless you confirm.
hs.spoons.load("Fastmail2Todoist", { path: __dirname }).capture();
