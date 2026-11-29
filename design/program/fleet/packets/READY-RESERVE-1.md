# READY-RESERVE-1 — nothing in a Swarm run compiles or pops in mid-fight

Seat: Devin SWE-2.1. Commit each step when green (stage only your own hunks, never `git add -A`).
RECEIPT.md with RAW output and the before/after COUNTS. Game boots ONLY via
`node scripts/fleet/game-lock.mjs run -- <command>` (one instance on this machine; it may wait).

## The owner's problem
"models loading on time when they come on the screen ... keeping the frame of the game a full
uninterrupted experience that's not hitching badly." A perf read (2026-11-28) found:
- Foundry gets a between-wave visual reserve from the real wave plan (src/render/renderer.js ~27001),
  but src/runtime/foundryVisualReservePlan.js ~132 returns null for EVERY OTHER arena; those get only a
  ship-exemplar warm at load (`cook.crucibleWarm`, renderer.js ~20054).
- 20-32 shader program links happen per Foundry run AFTER the loading veil (lamp lenses, keyed asteroid
  instances, enemy hull materials, beacon lamps, wasp plates, LOD0 player parts — see
  design/overhaul/14_PERF_PLAN.md, Nov 22 note). src/render/openingEffectWarm.js deliberately leaves
  most VFX families lazy.
- Not-ready bodies are hidden or drawn as a marker, then pop in.

## Build
1. Measure BEFORE: run scripts/probe-live-compile.mjs (or the renderer's compile counters) for a
   Swarm run through round 5 in the Foundry and in one other arena (find the dev switch for arena
   choice); record program links after the veil lifts (with names) and bodies drawn late.
2. Extend the reserve plan to every Swarm arena: derive the round's roster from the real wave plan
   (src/systems/survivalWave / survivalRoundPlan.js) and warm meshes, materials and programs for the
   next round's arrivals during the current round's calm beats (time-sliced, a few ms per frame).
3. Move the listed lazy materials and VFX families into the load-time precompile (behind the veil),
   paced so the veil does not freeze; the owner's rulings allow a slightly longer load for a smooth fight.
4. Measure AFTER the same way. Target: zero program links after the veil in rounds 1-5, zero late
   bodies. Paste both tables.
Do not touch src/render/arenaSets/* (another agent is changing arena lights there) or the combat-clock
files (src/runtime/committedCombatFrame.js, projectileDrawFrames.js, localCombatPublication.js,
requiredCombatOutcomes.js, src/render/weapons/presenter.js). Run touched tests and `npm run check:sim`.
