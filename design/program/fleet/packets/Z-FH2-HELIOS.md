# Z-FH2-HELIOS — docking at Helios is a place, not a cut to panels (brief fh2-content-first-hour-helios-berth-window)

Seat: zcode. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: 3D/UI looks: the screens a player meets in the first hour (plans/first-hour/README.md, "Show checklist").

Changes: stationBerthStage() in src/presentation/stationBerthStage.js returns the berth stage for every station except station_helios (line ~48). Read commit e02ee47db13 for how the berth window works. Take ONE still of Helios with the exclusion lifted (node scripts/ui-bench.mjs, or the existing world-stills tool if the berth stage is only there; find the shot id with git grep -n "berth" -- scripts/lib/uiBenchCatalog.mjs scripts/engine), open the PNG and look. Then delete the exclusion for good, and make one small polish pass on that one bay from what you saw (framing, window reads as the bay, no clipped or empty frame). Update test/station-berth-stage.test.mjs so Helios returns the stage. Do not touch station GLBs or foundrySet.js. One commit.

Number: Helios returns the berth stage (1 exclusion deleted); the still shows the bay through the window at 1280x720.

Budget: 25 minutes.

## Files
src/presentation/stationBerthStage.js, test/station-berth-stage.test.mjs

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Commit with [fh2:fh2-feel-frame-28-rubric-allows-selection-circle] in the message. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work. Commit with [fh2:fh2-content-first-hour-helios-berth-window] in the message.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`node scripts/test-kit/own-tree.mjs --own=src/presentation/stationBerthStage.js,test/station-berth-stage.test.mjs -- node --test test/station-berth-stage.test.mjs`. Then the one still, opened and looked at; the before (exclusion on) and after frames go in the receipt. A passing test is not a look.

## Do not touch
Station GLBs, src/render/arenaSets/foundrySet.js, src/render/uiStage.js, src/render/cas.js, anything outside the two files above.
