# CLOCK-1 — the player and the world live in the same moment (CLOCK-AUDIT-1 fixes 1–4, 6, 7)

Seat: Devin SWE-2.1 Max (devin3). Files: src/render/snapshotFence.js, src/core/renderUpdatePhase.js,
src/render/shipMicroMotion.js, src/render/asteroidMotionPresentation.js, src/render/vfx.js (only :15791 smoke cadence),
src/render/renderer.js ONLY the regions 31640–31700 (player pose writers) and 34900–34940 (camera/blend dt) with
small Edit-tool hunks (another lane edits other renderer.js regions), plus tests.

## Why
Owner: things "moving at different time-speeds", jarring. CLOCK-AUDIT-1 (read its receipt in full:
`.devshots/fleet/runs/CLOCK-AUDIT-1.ember.2026-11-30T13-20-31/RECEIPT.md`) found:
- the player ship is placed with a wall-paced lead (snapshotFence.js:1299–1315) while every other body is interpolated
  behind — **the player is early and everything else is late**; aim and targets live in different moments;
- four writers stack on the player's pose (renderer.js:31647–31696: lead → blend → continuity on top of the fence);
- camera follow and feel run on wall `presentDt` (renderUpdatePhase.js:203–228, renderer.js:34935), so the camera
  moves while the world is held (hit-stop, slow-mo, pause);
- micro-motion and rock shove floor dt (shipMicroMotion.js:1801, :2612, asteroidMotionPresentation.js:556) so things
  tick while paused; blend heal advances on wall dt (renderer.js:34908, snapshotFence.js:734) so bodies creep while
  frozen; projectile smoke spawns every 3rd frame (vfx.js:15791) so density depends on frame rate.

## Do
1. One presented moment: the player and every other body are drawn at the SAME presented sim time. Keep flight
   responsive the way current games do (input applied locally to the player's predicted state, then reconciled) but
   without a separate wall-clock lead: derive any lead from the presented clock's step, and render enemies, bolts and
   targeting at that same moment, or remove the lead if the input path already makes it unnecessary. Measure input →
   visible response before and after (the flight spec design/overhaul/10_ENGINE.md has the probe); it must not get
   worse than today.
2. One writer for the player's pose: the fence owns extrapolation/continuity; delete or feed the other smoothers so
   residual offsets cannot stack.
3. Camera and feel advance on the world frame dt (`worldFrame.dt`), except effects that must survive pause by design.
4. Micro-motion, rock shove and blend heal: no dt floor; zero world dt ⇒ zero advance.
5. Projectile smoke by accumulated time, not frame count.

## Check (all required)
- Focused tests for each fix (zero-dt ⇒ no advance; one presented time for player and enemy; one pose writer).
- `npm run check:sim` top-level "sha256" equals "baselineSha256" (presentation only).
- `npm run check:backend` (takes the lock itself; do not wrap) — every line no worse than noise; report
  worldClockSpreadMaxMs, cbP50, pace.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Look at captured frames of a fight (the gate writes frames/): bodies, bolts and the player line up; nothing smears.
- Commit by exact paths. Save `git diff -- <files>` as CLOCK-1.patch in the run folder before any revert.
