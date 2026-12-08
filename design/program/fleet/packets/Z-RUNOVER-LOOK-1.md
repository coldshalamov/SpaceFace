# Z-RUNOVER-LOOK-1 — Run Over / death screen is a punchy arcade beat

Seat: zcode. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: 3D/UI looks: the screens a player meets in the first hour (plans/first-hour/README.md, "Show checklist").

Changes: The Run Over (death) screen and the restart path at show sizes 1280x720 and 1920x1080, with the punk X-eyed spray-smiley mark as the death emblem (the mark exists as the game's icon and title tag; find it with git grep -il "smiley\|x-eyed\|xeyed" -- src assets docs design/overhaul; reuse the existing mark asset, do not invent a new one). Make it read as a punchy arcade beat, not a form: big result line, the score/round reached, one obvious primary action to restart (keyboard Enter/Space, click and pad button all work), a secondary action to quit to the title; short entrance, no dead wait. Check the restart path works from the screen via --walk. One commit. Start at src/ui/hud.js and the death-related screens (git grep -il "runover\|run over\|deathDial" -- src/ui); src/ui/orrery/deathDial.js is the existing instrument.

Number: Both sizes: the emblem, the result and one clear restart action read in a glance; every control reachable by keyboard, mouse, controller and touch.

Budget: 60 minutes.

## Files
The Run Over / death screen files and styles (find them first), and the emblem asset use. Skip any dirty file and report it.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
Frontend work: shoot the real screen over a still with `node scripts/ui-bench.mjs --shot=<id>` (seconds, no game boot; see docs/UI_VISUAL_ITERATION.md and design/frontend/STATION_STANDARD.md), OPEN the PNG yourself and look, fix what you see, and `--walk` every control on the screens you changed before you call them done. Take 1280x720 and 1920x1080. Before and after frames go in the receipt. A passing test is not a look.

## Do not touch
Anything outside the death screen and its restart path.
