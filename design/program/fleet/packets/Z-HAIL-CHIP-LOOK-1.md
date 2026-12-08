# Z-HAIL-CHIP-LOOK-1 — the HAIL chip and hail prompt look right at show sizes

Seat: zcode. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: 3D/UI looks: the screens a player meets in the first hour (plans/first-hour/README.md, "Show checklist").

Changes: During the Hitch ticket the player is told to hail the seam cutter: the HUD HAIL chip and the hail prompt carry that moment and nobody has looked at them yet. Shoot them (src/ui/hailTarget.js, src/ui/contactHailPrompt.js, the hudStyles that style them) at 1280x720 and 1920x1080 in the flight HUD, with a ship in hail range and nothing selected. Fix what looks wrong: legibility (contrast, size, the HUD's typographic voice), placement, overlap with other HUD pieces (objective line, radar, vitals, power bar), tap target size on the chip. One commit.

Number: Both sizes: chip and prompt are readable at a glance, nothing overlaps, the chip is a comfortable target (at least 44 css px).

Budget: 60 minutes.

## Files
src/ui/hailTarget.js, src/ui/contactHailPrompt.js, the hudStyles file(s) that style them (git grep -l "hail" -- src/ui | head), and the ui-bench scene entry if one is needed to show the chip. Skip any dirty file and report it.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
Frontend work: shoot the real screen over a still with `node scripts/ui-bench.mjs --shot=<id>` (seconds, no game boot; see docs/UI_VISUAL_ITERATION.md and design/frontend/STATION_STANDARD.md), OPEN the PNG yourself and look, fix what you see, and `--walk` every control on the screens you changed before you call them done. Take 1280x720 and 1920x1080. Before and after frames go in the receipt. A passing test is not a look.

## Do not touch
Anything outside the hail chip and prompt.
