# E-HEAT-DOOR-1 — which door raises WANTED heat: read the owner, brief the fix

Seat: ember. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Read-only trace (waste audit W1); writes one brief.

Changes: Read the heat owner (src/systems/heat.js, subscriptions at 358-461) and the four heist plants that emit heat:add (src/systems/plants/heistVanesOwnHull.js:155, heistWarshipPourPlate.js:104, heistWholeString.js:112, jobBorrowedAccordingToYou.js:78), plus the audit's W1 section in .devshots/waste-audit-2026-12-08.md. Nothing subscribes to heat:add, so a heist never raises WANTED heat. Decide which door is the design: does a comment in heat.js or lawSecurity say only a witnessed law incident may raise heat ("lawSecurity is the ONLY door into this writer")? Quote that comment's file and line. Then write a 10-line build brief for the fix into plans/first-hour/briefs/fix.heat-one-door.md: either file a witnessed law incident from each plant, or subscribe heat:add through _setHeat with the same clamp as the court listener (heat.js:365); name the files, the one door chosen, the delete of the other, and the test (a heist run to completion asserts state.player.heat > before). No source edits. Commit only the brief by exact path.

Number: One brief of about 10 lines naming the chosen door with the quoted comment as evidence.

Budget: 30 minutes.

## Files
plans/first-hour/briefs/fix.heat-one-door.md (new). Read-only everywhere else.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
Read-only; git grep -n "heat:add" -- src to confirm the four emit sites and zero subscribers before writing.

## Do not touch
Every source file.
