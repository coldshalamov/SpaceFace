# D-FH2-SEAT-13 — BATCH: the flight HUD keeps its one power row and the dead second builder of that row is deleted

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (1 job; write the receipt at minute 0 and update the row as the job lands; commit the job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: plan jobs fh2-converge-power-rail-dom-builder-delete (plans/first-hour/briefs/fh2.converge.power-rail-dom-builder-delete.md). The other job of this seat, fh2-engine-render-resolution-setting, is already done at HEAD (the Settings Video tab has the Render resolution row, default 720): it is not in this packet.

Changes: one job below, built by a subagent, refuted by a fresh one, and committed with its [fh2:fh2-converge-power-rail-dom-builder-delete] tag.
Number: the job LANDED or REVERTED with the refuter's reason; the named tests pass at HEAD plus the job through own-tree; check:sim:quick is not needed (no simulation file). The flight HUD looks and behaves exactly as before.

Budget: 60 minutes.

## Job 1 — fh2-converge-power-rail-dom-builder-delete: the old DOM power-rail builder, which nothing in the game calls, is deleted with its styles and its test cases
Files: src/ui/powerRail.js, src/ui/hud.js, src/ui/views/hudStyles.js, test/power-rail.test.mjs, test/swarm-one-instruction.test.mjs, test/fixtures/orbital-interface.js, test/worker-power-rail-view.test.mjs, test/inst-02-comms-fan-power-rail.test.mjs (hudStyles.js and the two extra tests are added to the brief's list because the CSS and the callers live there).

Facts found today (re-find every anchor with `git grep -n`; line numbers drift):
- `createPowerRail` (src/ui/powerRail.js ~:851-959) has NO caller in src or scripts. Its only callers are tests: test/fixtures/orbital-interface.js:8 and :143, and test/swarm-one-instruction.test.mjs:17 and :289. The live row is drawn by the orrery cluster (`.orr-hud-cluster .orr-cluster`), fed by `readRailModel` and `src/ui/orrery/hudAdapter.js`.
- Nothing but `createPowerRail` creates the class `sf-prail` or `sf-pslot` in src (`git grep -n "sf-pslot\|'sf-prail'" -- src`).
- Keep (live callers exist): `readRailModel`, `readBombBayModel`, `RAIL_SLOTS`, `SUPPORT_SLOTS`, `POWER_SLOT`, `SUPPORT_SLOT`, `FLIGHT_POWER_COPY`, `POWER_STRIP`, `slotDescription`, `railSlotTip`, `resolveSlotLabels`, `resolveSlotKeys`, `codeToLabel`, `liveTeachVerb` (written by src/ui/swarmTeaching.js, which is outside this job), `slotTeachMechanic`, the BAND_* and CLAIM_* constants, `SLOT_STATES`.

Step 1 — delete from src/ui/powerRail.js, in this order, each only after `git grep -n -w <name> -- src test scripts` shows no live user outside the deleted code:
- `createPowerRail` and its doc comment (~:845-959), `slotMarkup` (~:821), `socketVerb` (~:795), `capLabel` and `KEY_CAP_SHORT` (~:776-794, including the orphaned doc comment above `createPowerRail` that begins "A key cap is two or three characters wide"), `escapeRailText` (~:770), `sweepSvg` (~:763), `BANDS` (~:206), and the sweep geometry block with `SWEEP_R` and `SWEEP_CIRCUMFERENCE` (~:208-215).
- `applyClaims`, `worstState` and the CLAIM_* helpers they use: delete `applyClaims` (~:349-405) and `worstState` (~:335) only if the grep shows their sole users are the deleted builder and test/power-rail.test.mjs. If they have another user, keep them.
- Then delete every import and helper that became unused (for example `arsenalIcon`, `fhGlyph`, `pullWords`, `shoveWords`, `pinWords`, `lineWords`): grep each; delete only what has no other use in the file. Fix the header comment of the file if it describes the DOM builder.

Step 2 — delete from src/ui/views/hudStyles.js the rules that only styled the deleted DOM: `@keyframes sf-pslot-sweep` (~:1574), and every `.sf-prail*` and `.sf-pslot*` rule (~:1580-1630, ~:1703-1760, ~:2299, ~:2591, ~:950-954, ~:874, ~:1429-1465, and the comment block near ~:1683). Before deleting a rule that lists several selectors, remove only the `.sf-prail` and `.sf-pslot` selectors from the list. Keep the file's CSS template string valid (balanced braces and backticks).

Step 3 — in src/ui/hud.js remove the `.sf-prail` alternative from the selector lists (~:6054, ~:6141, ~:6240, ~:6606-6607, ~:6680) and leave the `.orr-hud-cluster .orr-cluster` alternative and every other selector exactly as is. Do not change what any of those functions do for the live cluster. Mentions of `.sf-prail` in files outside this job (src/localization/domBridge.js, src/localization/layout.js, src/systems/mobile/mobileCssSource.js, src/ui/hudAvoidRects.js, src/ui/orrery/visorHudSkin.js, src/ui/masslineCadenceReadout.js, test/crucible-focus.test.mjs, test/hud-contact-roster-visibility.test.mjs) are dead too: do NOT edit them; list them in the receipt as the follow-up.

Step 4 — tests, rewritten to the live model:
- test/power-rail.test.mjs: delete the test "the CSS sweep keyframe matches the JS ring circumference" (~:174-190) and the `SWEEP_CIRCUMFERENCE` import; delete every case that builds a rail with `createPowerRail` or reads `.sf-pslot` markup; keep and re-point the cases that call `RAIL_SLOTS`, `codeToLabel`, `resolveSlotLabels`, `readRailModel`, `railSlotTip`. If `applyClaims`/`worstState` were deleted in Step 1, delete their tests (~:100-172, :191) and say so in the commit message.
- test/swarm-one-instruction.test.mjs: delete the test "the power rail drops a socket hint only while its own verb card is up" (~:286-302) and the `createPowerRail` import; keep the `liveTeachVerb` import and the assertions at ~:269 and ~:281 that the card sets and releases `liveTeachVerb.mechanic`.
- test/fixtures/orbital-interface.js (~:143): remove the `createPowerRail` import and the line that builds the rail, mounts `rail.el` and sets `window.ORBITAL_QA.powerRail`. First `git grep -n "ORBITAL_QA.powerRail\|powerRail" -- test` and update any reader (test/fixtures/orbital-interface.html, test/frontend_orbital_transport.py, test/orbital-presentation.test.mjs) that needs it, or note that the reader never ran without it.
- test/worker-power-rail-view.test.mjs and test/inst-02-comms-fan-power-rail.test.mjs: run them first at HEAD; fix only a case that imports a deleted name or reads `.sf-prail`, and rewrite it to read `readRailModel` or the cluster instead. Do not delete a case that tests the live model.

Checks (each through `node scripts/test-kit/own-tree.mjs --own=<the job's files> --`):
- `node --check src/ui/powerRail.js src/ui/hud.js src/ui/views/hudStyles.js` (one file per command)
- `node --test test/power-rail.test.mjs test/swarm-one-instruction.test.mjs test/worker-power-rail-view.test.mjs test/inst-02-comms-fan-power-rail.test.mjs test/orbital-presentation.test.mjs test/five-powers-merge-4242.test.mjs test/rc-05-travel-fallback-key.test.mjs test/arsenal-presentation-surfaces.test.mjs`
- Leftover grep, must show nothing outside the files listed as follow-up: `git grep -n -E "createPowerRail|SWEEP_R|SWEEP_CIRCUMFERENCE|sf-pslot-sweep|sf-pslot" -- src test scripts`.
- Look: `node scripts/ui-bench.mjs --shot=<the flight HUD id from scripts/ui-bench.mjs --list>` before the deletion and after it; open both PNGs and confirm the power row is identical. No game boot.
Commit: `git commit -m "The flight HUD's one power row no longer has a dead second builder, its styles or its tests [fh2:fh2-converge-power-rail-dom-builder-delete]" -- <the job's files>`.

Rules this job carries: a delete greps for leftovers (imports, tests, docs that name it); a behaviour change a test pins updates that test in the same commit; never `git add` a path that is not the job's; never edit design/program/engine/replays.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, src/ui/swarmTeaching.js, src/ui/orrery/hudAdapter.js, and anything outside the job's files.
