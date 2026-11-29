# TRUTH-FIX-1 — four real defects from the landed-work audit, plus the four red fast tests

Seat: DeepSeek V4.1 Flash (cursor), implementation. A previous worker was stopped part-way and left
UNCOMMITTED partial edits in some of the files below (src/systems/weapons.js, src/systems/input.js,
src/render/openingEffectWarm.js, src/render/renderer.js, test/fixtures/source-slice-eval-allowlist.json,
and possibly tests). Read `git diff` on each file you own first, keep what is correct, finish the rest.
Other agents also have uncommitted edits in this tree: commit ONLY your own hunks (use `git add -p` or
stage whole files only when every hunk in them is yours). Commit each fix alone when its tests are green (stage exact
paths only, never `git add -A`; merge never rebase; other agents share this checkout). Do not boot
the game. Write RECEIPT.md with RAW output of every check.

1. ONE weapon lockout law. The HUD moved to per-gun heat slots (Workstream A, src/ui/orrery/hudAdapter.js
   `weaponHeatSlots`) and retired `weaponVentUntil` (src/ui/crucibleCombatReadout.js ~63), but
   src/systems/weapons.js still WRITES `weaponVentUntil` (~1248) and still GATES fire on it (~1573).
   So a gun can be locked by a clock the player cannot see. Make the per-gun heat state the only law:
   remove the old write and gate, and move any remaining reader to the heat slot. If `npm run check:sim`
   moves because of this intended change, re-record the golden in the same commit and say so.
2. Rope hold time uses the wall clock inside the sim: src/systems/input.js ~2761-2764 measures the
   massline hold duration with `performance.now()`. Use sim time (`state.simTime`) so replays match.
   (Telemetry stamps at ~2083 and gamepad.js ~653 may stay.)
3. First-hit hitch: `warmHullHitFlash` (src/render/hullHitFlash.js ~117) has no caller, so the first
   hit on each hull clones materials mid-fight. Call it from the existing load-time warm path (find
   where opening/crucible warms run: src/render/openingEffectWarm.js, renderer.js `crucibleWarm`) for
   the hulls about to appear. Add a test that the warm leaves no clone work for the first hit.
4. The four red `npm run test:fast` files. For each, decide FIXTURE ERROR vs REAL BUG and fix the right
   side (never just delete assertions):
   - test/swarm-first-throw-contact.test.mjs (~256 five-cap final line `0 !== 1`; ~268 saved receipt
     replayed after announcer start `1 !== 0`)
   - test/ui-control-labels.test.mjs (~112 expects 'RMB / P', gets 'P': check what the Line is bound
     to in src/data/inputContexts.js / swarmControls.js; the label must name the real bindings)
   - test/render-clock-hygiene.test.mjs (src/render/worker or src/runtime ordinaryFlightPicture.js
     :13 and :454 use performance.now() in render animation: use the presented clock, or, if it is
     host-side pacing and not animation, add it to the approved list with a one-line reason)
   - test/source-slice-eval-guard.test.mjs (package-geometry-detach.test.mjs and
     swarm-menu-scene-warm.test.mjs use `new Function` source-slice eval: rewrite them to import the
     real module, or list them with a reason)
Finish with `npm run test:fast` and `npm run check:sim` (paste the summaries).
