# Z-FH2-HELIOS-2 — the berth prewarm test follows Helios opening the berth (follow-up to 6618ea82ed3)

Seat: zcode. One scoped fix, commit by exact paths. Do not push. No game boots.
Checklist row: Z-FH2-HELIOS receipt review (12-08 09:15): 6618ea82ed3 left test/ui-stage-berth-prewarm.test.mjs red at HEAD.

Changes: 6618ea82ed3 deleted the station_helios exclusion in src/presentation/stationBerthStage.js, so docking at Helios now opens the live berth stage on the Concourse like every other station. test/ui-stage-berth-prewarm.test.mjs:232-244 ('a painted Helios berth skips approach work and a Ceres berth prepares after range clears') still asserts `stationScreen.stage({ state }) === null` for station_helios at line ~241. Rewrite that case to the new rule: a Helios Concourse arrival returns `{ scene: 'berth' }` and prepares approach work after range clears, the same as Ceres. Only a work-door arrival (the first-dock Jobs arrival, `stationArrivalDestination === 'contracts'`) skips it. Keep the Ceres half unchanged. In src/render/uiStage.js:594, the 'painted-berth' reason string now describes a case that cannot happen for Helios. Reword that one comment or reason string to the true rule, and change nothing else in that file. test/station-field-hardware.test.mjs asserts `.scene` on a function, which is always undefined. If that assert touches the Helios berth, make it call the function and assert on the result. If it does not, leave it alone and say so in the receipt. One commit with [fh2:fh2-content-first-hour-helios-berth-window] in the message.

Number: test/ui-stage-berth-prewarm.test.mjs passes at HEAD plus your edit (10/10), and test/station-berth-stage.test.mjs still passes.

Budget: 25 minutes.

## Files
test/ui-stage-berth-prewarm.test.mjs, src/render/uiStage.js (line ~594 only), test/station-field-hardware.test.mjs (only if its assert covers the Helios berth)

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: commit only your own hunks with scripts/fleet/own-commit.sh, or skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work. Never run `grep -r` from the repo root.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test test/ui-stage-berth-prewarm.test.mjs test/station-berth-stage.test.mjs test/station-field-hardware.test.mjs`

## Do not touch
src/presentation/stationBerthStage.js, station GLBs, src/render/arenaSets/, anything in src/render/uiStage.js beyond the one line, and anything outside the files above.
