# VANQUISH-1 — a kill is a satisfying vanquish: fire, pieces with momentum, smoke, a beat

Seat: Devin SWE-2.1 Max (devin3 — you did HIT-FEEL-1; read its receipt). Files: the death/destruction presentation
(src/systems/dyingHull.js presentation seams, src/systems/aftermathWrecks.js, src/render/combat/causalStructuralBurst.js,
src/render/combat/arcadeStructuralFx.js, src/render/vfx/explosionPresentationVfx.js, src/render/vfx/** and the wreck
pieces), death audio, plus tests. Small Edit-tool hunks only in src/render/renderer.js and src/render/vfx.js.
NOT src/render/arenaSets/** (FOUNDRY-HALL-1 owns them).

## The owner's words (2026-11-30)
"When they blow up they should have a satisfying vanquish animation with flames or whatever — I think we sort of have
that but idk how close to optimal it is." And on physics: enemies are vanquished with physics; a knocked enemy tumbles as
a bowling ball (TUMBLE-READ-1, running beside you). Kills never shake the screen (plan D4; HIT-FEEL-1 removed it).

## Do
1. Look first: capture kills of a Wasp, a Bruiser/Bastion and a boss through the lock
   (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=6 --max-min=7 --out=<run>/probe-before`),
   open 6+ frames per class around the death and write what the death looks like today.
2. Make the death feel like an A-list vanquish, sized for this engine: a hot core flash at the hull (never a screen
   white-out), fire that licks out of the breach for a moment, the hull breaking into a few large pieces that KEEP the
   ship's momentum and spin (a ship killed at speed keeps flying as tumbling wreckage — it can still hit things: the
   room is a weapon), embers and a smoke trail that thins, a heavier, longer version for heavies and bosses, a short
   distinct audio thump + crackle by class. A kill by collision/room reads as a crunch, a kill by gunfire as a burst.
3. Everything pooled, every variant warmed before the veil (R27), zero per-kill allocation, deterministic piece
   trajectories derived from sim state.

## Check (all required)
- After capture (same command, `--out=<run>/probe-after`): 6+ frames per class, before vs after described in the receipt.
- Focused tests: pooled, allocation-free kill path; pieces inherit velocity/spin; no camera shake on kills.
- `npm run check:sim` unchanged (presentation only unless wreck pieces are sim bodies — then re-record the golden on
  purpose and say why). `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Keep each lock turn under ~8 minutes. Commit by exact paths.
