# W2-FREIGHT-LANE — the Foundry's freight line runs a short flight up-screen of the opening fight, not 1,420 WU away behind the last bay row

Seat: Claude builder (simulation lane, the only sim writer while it runs). The design call is made below; build exactly it. Commit by exact paths when your checks pass. Do not push.

Changes: the freight line (400 t containers at 140 WU/s that crush hulls; "Under the freight" kills; rounds 12, 16, 19, 20 and 27 build on it) moves from hall z 1680 to z 800. The two south side-wall doors, one partition gap and the last two bay rows move so nothing clashes with the new strip. The lane mechanic itself is unchanged.
Number: lane distance from the pilot's start (z 260): 1,420 WU → 540 WU; side-wall doors overlapping the lane's portal band: 0 today → still 0 after the move (the doors at along 760 would overlap a lane at 800, so they move to 560).
Budget: 2 hours.

## Why
The line was authored to cross the middle of the old small hall. When FOUNDRY-HALL-1 made the hall five times bigger, the line was parked behind the last bay row. Every pad, door pair, hearth and fight stayed in z -1950..500. From round 4 the player hears the horn and never sees the Foundry's headline hazard. The opening camera (`src/render/foundryOpeningCamera.js:5-6`) shows about 560 WU up-screen of z 130, so the first frame's top edge is near z 690. At z 800 the line shows the moment the pilot moves up about 110 WU, and its rails and amber dashes read almost at once. Do not promise it in the first frame; that would be a camera or berth move, and it is not this job.

## Build (the design call)
1. `src/data/foundryHall.js`
   - Line 44: `FOUNDRY_FREIGHT_LANE_Z = 800`. The partition gap, portals, tunnel solids, strip tests and render all read this one constant. Change nothing that reads it.
   - Lines 66-69: the neighbouring partition gap `{c:1180,h:190}` becomes `{c:1420,h:190}` (clear of the new bay rows, 240 WU from the lane gap 710-890).
   - Lines 87-90: `door_w_s` and `door_e_s` move from along 760 to along 560. They then span 504-616, 140 WU clear of the portal band (756-844), and clear of the partition south doors at along 600. Do not use 860; it touches the door edge and puts a spawn mouth 8 WU from the crush strip. `door_w_n` and `door_e_n` stay at -760.
   - Line ~414/426: `BAY_ROWS = [-1560,-1060,-560,-60,440,1190,1650]` (940 → 1190, 1360 → 1650). `BAY_GRID` is unchanged. Row 1650 loses its far-wall pieces to the existing HZ-120 rule; accept that. Row 440 loses the pieces that would touch the strip (the existing strip rule already drops them).
   - Rewrite the stale comments at lines 14-16, 43 and 62-64 ("south wall, with the freight line", "near the south wall").
2. `src/data/swarmFloor.js`: comments only (lines 22-23). The pads already clear the strip.
3. `src/render/arenaSets/foundryLevelArchitecture.js`: the render follows the constant with no logic change. The tall south-wall dressing at lines 320-334 (buttresses, pipes, hazard blocks at south+190) was composed as the backdrop behind a lane at 1680. Leave it in place; the lead will judge it in a still after you land. Do not add a second lane or any new dressing.
4. Do NOT touch `src/systems/freightLane.js`, `src/systems/swarmCourseTwists.js` or `src/data/swarmCourseCast.js`. They read the lane from `hall.freightLane`.

Files: `src/data/foundryHall.js`, `src/data/swarmFloor.js`, `test/foundry-hall.test.mjs`, and, only where an assertion pins the old lane, door or bay-row numbers (1680, 760, 940, 1360, 1180), `test/foundry-render-set.test.mjs`, `test/foundry-layout-clearance.test.mjs`, `test/foundry-light-bake.test.mjs` and `test/foundry-first-screen.test.mjs`. Restate such an assertion at the new number with the new rule in its message. If a baked light or layout artefact is now stale, report it; do not re-bake it.

## Checks
- New in `test/foundry-hall.test.mjs` (each fails on today's code or pins the new clearance):
  a. `|FOUNDRY_FREIGHT_LANE_Z - FOUNDRY_HALL_START.z| <= 600`, with the message "the freight line stays within one short flight of the opening fight".
  b. No hall door's span `[along-56, along+56]` on a side wall overlaps the portal band `[lane-44-24, lane+44+24]`.
  c. The optic fuse berth disc (centre z 498, radius 230) stays at least 36 WU clear of the strip.
  Keep the enclosure sweep and the door assertion at lines 55-75.
- `foundry-render-set.test.mjs:525` has an "at least 30 bays" floor. If the bay count drops below it, restate the floor at the new count, with the reason in the message.
- Run through the watchdog only, at most 8 files per call:
  `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`
  - Batch 1: foundry-hall, foundry-layout-clearance, foundry-render-set, foundry-light-bake, foundry-first-screen, foundry-round-one-ammo, foundry-press-trap.
  - Batch 2: freight-lane, freight-visual, swarm-course-twists, swarm-course-twists-fix-r5b, swarm-lanes, swarm-late-rounds, swarm-first-run-1, swarm-floor-apron.
  - Batch 3: ovh-02-all-arena-floor-shops.
  - The watchdog writes no log file; redirect its output to a scratch file and read the `ℹ pass/fail` lines.
- `npm run -s check:sim` must still end with sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. It is an Adventure flight replay and must not move.
- `node scripts/engine/behaviour-lock.mjs check`: the Foundry Swarm replays (swarm-r*, boss-*, swarm-chain, swarm-restart) are expected to move, because the hall solids moved. Run the check twice. Report which replays move and confirm that each moves to the same hash both times. Do NOT re-record them; the lead re-records them right after you land.
- Expected moved fixtures besides the replays: any fixture that hashes Foundry solids (for example `swarm-course-golden-r1-9`). List each one red in your receipt; do not re-record it, the lead does.
- Known red before you started (not yours): `foundry-render-set` round four.
- If a red test fails in the same way on `git show HEAD:<file>` (a source swap), it was not yours. Name it and move on.

## Rules
Commit with `git commit -m "<message>" -- <exact paths>` so your commit cannot sweep another agent's staged files; end the message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Edit only the files named. No game boots, browsers, world stills, ui-bench shots or captures; the lead shoots the before/after stills. Never stash, reset, restore, rebase or amend. Some files are CRLF; keep their line endings (check with `file -b`). Receipt: what the player now gets, the files, the commit hash, the test results, and the replays that moved.
