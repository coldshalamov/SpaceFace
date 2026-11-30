# LOAD-1 — shorter loads without giving back a single frame (ruling R27)

Seat: DeepSeek (OpenCode Go, max reasoning) or Devin. Files: the boot/loading path (src/core/bootWork.js,
src/core/newGameBoot.js, src/ui/crucibleLaunch.js, src/ui/loadingPresenter.js, the flight reserve builders
`_buildRunFlightReserve` / `_prepareFlightStockReserve` and the precompile/warm path in src/render — small Edit-tool
hunks only in src/render/renderer.js, other lanes edit it), the Electron main process cache settings (electron/ or
main.js — find it), asset fetch/cache code, plus tests and scripts/probe-owner-baseline.mjs (report lines only).

## The rule (read design/overhaul/00_RULINGS.md R25 and R27 first)
Owner, 2026-11-30: "in no case should we ever sacrifice gameplay framerate and stability for loading time. I'd rather
wait 2 full minutes for it to load and play smooth after that. I think we can do better on both fronts though."
So: everything a run can show is still prepared before the veil lifts. Loads get faster ONLY by doing the same work
better. Any change that shortens the load but adds a gameplay hitch, a late body or an on-glass compile is reverted.

## Why
Cold gate profile today: launch → title ~31 s, title → control ~31 s (Swarm round 6), of which the Foundry flight
reserve alone took ~16 s for 63 ships (`.devshots/perf/check-backend-20261130-101025/summary.txt`, "reserve:" line).
Nobody has measured the owner's real path: a persistent (warm) profile, title → Swarm round 1, and New Game → Adventure
control.

## Do
1. **Measure first.** Through the lock, time the real first-hour paths on a cold AND a warm persistent profile:
   launch → title, title → Swarm round-1 control, title → Adventure (New Game) control, Run Over → Again → control.
   Name the top 5 costs with milliseconds (compile, upload, fetch, reserve build, sim worker boot, waits).
2. **Use the idle time.** The player spends 10–60 s on the title and the Swarm setup screen and on Run Over. Prepare
   the most likely next run there (the default Foundry round-1 cast and stage, the Adventure opening) in small time
   slices that never hitch the title (its frame time stays flat) and that are reused when the player presses Play.
3. **Do the same work better:** parallel shader compile (KHR_parallel_shader_compile, many programs in flight, poll —
   check it is really used everywhere), warm caches across launches (GPU program cache and HTTP cache enabled and
   persistent in the Electron profile), concurrent instead of serial awaits where there is no dependency, no repeated
   work between Again runs.
4. Report before/after for every path, cold and warm.

## Check (all required)
- Before/after timings table in the receipt (cold + warm, each path, 2 runs each — the machine is noisy).
- `npm run check:backend` (takes the lock itself — do not wrap): programsOnGlass 0, standIns 0, bodiesLate no worse,
  solidUndrawn600 no worse, cbP50 no worse than noise (22.2 ± 3.3), and the title's frame time while warming stays flat
  (show the numbers). A faster load that worsens any of these is reverted.
- `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit each step by exact paths.
