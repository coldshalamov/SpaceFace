<!-- LIFETIME: SUPERSEDED by design/program/ENGINE_PLAN.md (2026-12-04). Reference only. -->
# Speed checklist (lead, 2026-12-04)

The only active performance plan. Every earlier performance plan (10_ENGINE, 14_PERF_PLAN, 21/22/23/27, CX-001/2/3,
19_PERFORMANCE_EXECUTION_GUIDE) is reference only. They each built a new path beside the old one and stopped; this
list finishes them.

**Rules.** A line is **done only when the old path is deleted** and nothing imports it. No measure-first stages, no
game boots or captures by helpers. Check with focused `node --test`, `node --check`, `npm run -s check:sim`. Speed
number: `node scripts/perf-crowd.mjs --sim-only` → `cpu=` (laptop), full `perf-crowd --hardware` on the T4 (judge).
Any session after a reset continues from the next unchecked line; nobody writes a new plan.

**Score.** Baseline 2026-12-04 (master f096ccbb557): sim `cpu=33.5 ms/step` on the loaded laptop (to be re-taken
once on unchanged code; earlier headless tape runs read ~15-17 ms p50). T4 Round 5: 21.4 fps. Laptop round 1: 22 fps.

## What actually sets the frame rate (read from the CX-001 ledger already on disk, no new captures)

The frame floor is ~24 ms and flat from 6 to 21 ships, so it is a **fixed per-frame cost**, not per-ship cost. On
the laptop, round 1 (only 148 draws): main-thread work 36 ms/picture = draw 16 + prepare 8 + interface 4.5 + rest;
GPU world pass 19 ms. Clean ablations: masking 11 lights to 1 saved **7.35 ms**; hiding the static Foundry room
(18 draws but **457k → 234k triangles**, 49% of the frame) saved **5.1 ms** and 5.85 ms of GPU. The post chain and
shadows are not large. So the order is: lights, the room's triangles, per-frame JavaScript, then crowd scaling.
The simulation lines below matter for crowded rounds and world pace, **not** for the round-1 frame rate.

## Per-frame fixed cost (target: laptop round 1 ≥ 45 fps, then 60) — lead owns the design
- [ ] P1 Lights: every material loops over all ~11 lights per pixel because light count is baked into every
      program. Static room lights go into the Foundry light bake (stored light, already built); moving/transient
      lights (muzzle, explosions, thrusters) share a pool of 4 nearest dynamic lights. Delete the per-scene light
      list that feeds every program.
- [ ] P2 Static room triangles: 457k triangles for an 18-draw room. Decimated LODs for the room's heavy props in
      the forge pipeline (no visible loss at gameplay distance), plus the existing 4×2 sector culling.
- [ ] P3 Per-frame JavaScript (prepare 8 ms + interface 4.5 ms + draw guard/program 5.5 ms): whole-graph matrix
      walk, per-root shadow policy, per-row sweeps and the unready-draw guard become event-driven or cached;
      interface redraws only on change. (Absorbs D6.)

## Simulation (target: cpu ≤ 8 ms/step — crowded rounds and world pace)
- [ ] S1 Projectiles out of the Rapier world (hits are already JS swept segments). Delete the projectile body branch.
- [ ] S2 Simulation-owned deterministic sleep, saved with the state; delete the always-awake path (`s0BodySleep`).
- [ ] S3 AI off-slot members apply cached steering only, zero allocation; roster passes run on membership change.
- [ ] S4 Delete the worker's legacy stop-and-wait clock (`localClock.legacy`, `legacyStopAndWait`, `LEGACY_STALE_ACK_MS`).
- [ ] S5 Remaining O(n²) scans onto the spatial hash (tether, mining pickup copy, weapons list loops, pickup fallback).

## Feed from simulation to picture (target: one path)
- [ ] F1 One publication path: the committed combat frame / pose table. Delete the mirror (`presentationPublisher`,
      `presentationWorld` snapshot route, `snapshotFence` duplicate) once every reader is on the one feed.
- [ ] F2 One world clock: fold `presentationSimClock.js` into `worldFrame.js`; move the remaining `state.simTime`
      render reads onto the WorldFrame.

## Drawing (target: 60 fps T4 Round 5, zero undrawn bodies at 600 ms)
- [ ] D1 Prewarm every program a run's roster can use during loading, keyed by archetype; no mid-fight compiles.
      Delete the late-admission path it covers.
- [ ] D2 One hull batching path, no cohort cap; delete the losing batchers and their per-frame probes.
- [ ] D3 Projectiles on one pooled path (extend `energyBoltPool` past ENERGY_CARD); delete per-projectile groups.
- [ ] D4 Pickups, wrecks and debris on instanced pools (the `creditChipBatch` / asteroid bucket pattern).
- [ ] D5 One readiness gate: collapse the 13 admission/readiness modules into one owner.
- [ ] D6 Per-frame work proportional to changes, not entity count: shadow-caster policy and batch membership on
      spawn/despawn/visibility events; delete the per-frame scans.

## Log (one line per landed item: date, line, commit, cpu/fps before → after)
