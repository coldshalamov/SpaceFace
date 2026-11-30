# CLOCK-AUDIT-1 — does everything on screen move on one clock? (READ-ONLY investigation)

Seat: Ember (muse). READ-ONLY: change no tracked file, commit nothing, do not start the game. Receipt only, with
file:line evidence.

## Why
The owner: "weird objects moving at different time-speeds", "different frame rates", jarring. The intended
structure: the simulation runs at a fixed 60 Hz in a worker; the renderer presents ONE interpolated world time each
frame and every moving thing (ships, rocks, projectiles, ropes, debris, VFX, HUD markers, camera, idle motion)
is placed from that one presented time. Earlier work (design/overhaul/21_ONE_OWNER_PLAN.md, 23_BACKEND_PROGRAM.md)
removed several cadences (cosmetic cadence, runtime governors). Find what is still on its own clock.

## Do
1. List every place in src/render, src/ui, src/core/presentationRunner.js, src/audio (if it drives visuals) that
   advances motion using something other than the presented world time / frame delta from the one runner:
   performance.now / Date.now / requestAnimationFrame timestamps / setInterval / setTimeout / CSS animations used
   for in-world motion / per-system accumulators / "every N frames" cadences / fixed-step loops / physics-free
   extrapolation / lerp-to-target smoothing with its own rate. file:line each, with what it moves.
2. Classify each: (a) world motion that must use presented sim time (anything that represents a body or force),
   (b) presentation-only that should use the one frame delta (camera, HUD tweens, idle motion), (c) legitimately
   wall-clock (UI menus, loading veil). Flag every (a) or (b) that is on its own clock — those are the "different
   time-speed" defects. Note anything that keeps moving while the sim is paused/slow-mo or freezes while the sim
   runs.
3. Look for two writers of one pose (e.g. a body placed by the snapshot AND by a local predictor/smoother), and
   for anything sampled from a stale snapshot while neighbours use the interpolated one.
4. Rank fixes by how visible the defect is in a fight, with the exact seam.

## Receipt
Findings with file:line and confidence; then the ranked fix list. No finding without file:line.
