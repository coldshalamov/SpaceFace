# fh2-engine-render-hud-steady-frame-gate: A calm flight frame writes nothing to the page, and a test keeps it that way

- **Player gets:** The HUD stays cheap for good: a new gauge that rewrites the page every frame fails a test the minute it lands, so the hitches it would cause never reach a player.
- **Feel / skill / environment:** Feel: level frames in long sessions. Skill: none. Environment: none.
- **Design call:**
  - The binder (`src/ui/kit/bind.js`) and its two move jobs (`fh2-engine-render-hud-bind-massline`, `fh2-engine-render-hud-bind-cluster`) make each widget quiet. This job proves the whole flight HUD is quiet and ratchets it.
  - One gate test, through the live producer: `test/hud-steady-frame-gate.test.mjs` mounts the real `createHud` on the fake DOM (`test/helpers/hud-fake-dom.mjs`, as `test/fuel-crack.test.mjs` does), runs 30 frames to settle, then 300 frames of unchanged state and asserts the counting DOM saw zero style, attribute, class, text and `hidden` writes anywhere under `#hud`. It then changes one value (hull) and asserts writes happen and stop within two frames.
  - Extend the fake DOM with a write counter (a counting wrapper installed by `installDom`, off unless a test asks); it counts writes that change nothing as writes too, so a rewrite of the same value is caught.
  - The ratchet is a source scan in the same test: a list `FLIGHT_FRAME_FILES` of the per-frame HUD modules (hud.js, masslineHud.js, orrery/flightCluster.js, orrery/speedDial.js, flightHelm.js, bandHud.js, markerCanvas.js, floatingText.js, alerts.js, fieldHud.js, damageIndicators.js, crucibleCombatReadout.js), each with the count of raw `.style.x =`, `.textContent =`, `setAttribute(` sites outside build-time code, stored in `test/hud-write-budget.json`. A count may only fall. Files this wave did not move (floatingText, alerts, fieldHud, damageIndicators) get their current count as their budget; they are the next tidy batch.
  - If the gate finds a real per-frame writer in `hud.js` that the binder missed, fix it only if it is one site in a function named by the failing assertion; otherwise record it in the budget file and report it.
- **Build:**
1. Counting wrapper in `test/helpers/hud-fake-dom.mjs`.
2. `test/hud-steady-frame-gate.test.mjs` and `test/hud-write-budget.json`.
3. Fix at most the single-site writers the gate names; list the rest in the report.
- **Files:** test/helpers/hud-fake-dom.mjs, test/hud-steady-frame-gate.test.mjs (new), test/hud-write-budget.json (new), src/ui/hud.js (single-site fixes only; take only your hunks). **Lane:** screens
- **Deletes:** Nothing; it adds the gate.
- **Done means on:** Always; the gate runs with the ordinary test set.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-hud-bind-massline, fh2-engine-render-hud-bind-cluster
- **Wave:** 3

## Lead correction (12-09, verified at HEAD — overrides mount recipe/scope above)

1. **Drive the real producer:** `createHud(ctx, alerts)` with alerts created as uiRoot does (`uiRoot.js:856,1051` — omitting alerts silently skips `alerts.tick()`), then `hud.frame(1/60)` ×30 settle + ×300 measured, on live-shaped sim state (fuel-crack mount alone never runs frames). Extend `test/helpers/hud-fake-dom.mjs` counting wrapper (counter off by default, local dep-test semantics incl. text-node `.data` writes) AND make its fake `performance.now()` advance by dt per frame (injectable/opt-in) so time-based writers (alerts expiry etc.) cannot look falsely quiet.
2. **Scope honesty:** zero-writes assertion covers the `createHud` subtree only (helm/cluster/floatingText/damageIndicators/markerCanvas DOM inside it). `fieldHud`/`crucibleCombatReadout` are scan-only coverage. Canvas marker repaints are not DOM writes. Name the scope in test title/comments — no "whole HUD zero" overclaim.
3. **Scan ratchet definition (decided):** `test/hud-write-budget.json` records per-module counts of raw per-frame-pattern sites (`textContent=` / `.data=` / `setAttribute(` / `style.` assignments) OUTSIDE construction code, where construction = top-level/build/init/mount functions and the existing build-time regions the dep tests already delineate (massline :2350+ construction precedent). Record HEAD counts; counts may only fall. If the steady gate finds a live steady writer in the createHud subtree: fix single-site in hud.js if the site is hud.js (in Files), otherwise record it in budget JSON as a known site with module+count+reason and exclude exactly that site from the zero assertion by name — never silently weaken. Still shot id `flight-hud` may not exist; if hud.js changed and no such id, use closest flight shot and report.
4. Dirty hud.js entityIndex hunk outside regions — own-commit begin, commit only yours.

## Risk tier and checks
Tier 2. `node --test test/hud-steady-frame-gate.test.mjs test/ui-kit-bind.test.mjs test/hud-g-lag.test.mjs test/lean-presentation-hud.test.mjs`. `check:sim` does not run. One still only if hud.js changed: `node scripts/ui-bench.mjs --shot=flight-hud`. One fresh reviewer, one fix round.

## Done when
- A calm flight frame performs zero writes under the real HUD (the gate proves it).
- A hull change shows on the HUD within a frame and then the writes stop.
- Number: writes in 300 settled frames of the whole HUD, before (first run of the gate on HEAD) -> 0.

## Stop rules
- Budget 45 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer (the real `createHud`), never by setting the field by hand.
