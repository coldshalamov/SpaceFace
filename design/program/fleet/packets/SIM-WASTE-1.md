# SIM-WASTE-1 — stop computing things that cannot matter right now (the owner's "dumb things")

Seat: DeepSeek (after SIM-COST-1 — read its receipt first; skip anything it already fixed). Files: src/systems/aiPorts.js
and the sensor batch (src/ai/stack.js, src/ai/perception.js), src/systems/activityRuntime.js, the main-thread activity
re-classify (src/render/renderer.js ~:34621 `activity-frame` — small Edit-tool hunks only), src/ai/trace.js /
appendCombatTrace, the system/plant registry (src/core/registry.js and plant scheduling), src/core/simCoreFlags.js
(`s0BodySleep`) and the wake paths, src/systems/ilexArk.js, src/core/collisionProxyManifests.js, plus tests.
NOT src/systems/survivalArena.js / swarmArena.js / src/render/arenaSets/** (FOUNDRY-HALL-1 owns the hall pieces).

## The owner's words (2026-11-30)
"There must be stupid things we're calculating in real time ... things way off-screen or irrelevant to immediate
gameplay being calculated ... my idea had been for a lot of things to be deterministic until I acted on them ...
my priority right now is finding the dumb things we're doing that'd give us clear gains."

## Measured (Opus waste hunt, 2026-11-30; outputs and CPU profiles in the lead's scratchpad `waste/`)
Live round 6: worker step 15–21 ms against the 16.7 ms slot → world 0.70–0.91 speed. Bench shares (machine-loaded):
1. Sensors: range 1600 WU (aiPorts.js:52) — every enemy builds a contact record, hostility, threat, sort and avoidance
   pass for every body; 82% of contacts are inert hazards (walls, rocks, pods, wrecks); sensor batch ~10.2% of the step,
   `_ephemeralSensorFramesFor` 8.6% of worker CPU. FIX: keep hazards only inside an avoidance horizon (speed × 1.5 s +
   radius) plus throwable bodies near the hull; ships, shots and objectives unchanged.
2. Activity classifier: Swarm has no far tier yet `classifyWorld` runs every tick — its 3-tick reuse needs
   `counts.s3 === 0` (activityRuntime.js:2229) and never fires; ~7% of the step. The main thread re-classifies its
   mirror at 10 Hz too. FIX: static/inert dormant bodies do not block reuse; the main thread reads the worker's tiers.
3. Combat trace: `appendCombatTrace` (trace.js:27) canonicalizes, JSON-encodes and hashes every combat event (2.2% of
   worker CPU) though gameplay only reads the event ring. FIX: keep the ring; compute the digest only for test/golden
   runs or on demand (behind the dev flag if it is part of hashed state).
4. Adventure: ~140 systems and 177 plants tick at 60 Hz wherever their content lives (117 systems < 0.2 ms each = 12% of
   the step; 151 plants < 0.01 ms = "am I relevant?" polling; `ilexArk._find` scans all entities 7× per tick for an ark
   not in this sector, ilexArk.js:50/249). FIX: systems/plants declare their places and wake events; the registry runs
   them only there or when woken, passing elapsed time (cadence stamping already supports it).
5. Adventure: 33 of 72 dynamic Rapier bodies at rest never sleep (`s0BodySleep` false, simCoreFlags.js:41); the world
   step is ~15% of the Adventure step. FIX: enable sleep + wake-ups on impulse, field, tether and job paths (the flag's
   comment names the 3 routes that broke last time — fix those).
6. Collision-proxy fingerprint re-checks ~30 fields per body per step (collisionProxyManifests.js:399-516, ~1.6% in
   Adventure). FIX: bump `body.revision` on edit and compare that.
7. The "geometry cache rebuilt ~144× per 30 s" in an Adventure capture has no known source: add a per-cache rebuild
   counter with reasons (dev build only), find it (candidate: dockingCorridor.js:265-315 proxy cache near Helios).

## Check (all required)
- `node scripts/bench-sim-fight.mjs --scene=swarm6|adventure --profile` before/after (matched `--ab` arms; the machine
  is noisy) — report per-system ms and step p50/p95.
- Determinism: `--hash` twice per scene. A pure skip/cache keeps hashes equal; anything that changes behaviour (sensor
  horizon, body sleep, system wake) moves a hash — only intended, tested, and the 47-A golden re-recorded in the same
  commit with the reason if it moves.
- Feel: a Swarm round-1–6 capture through the lock; enemies still avoid walls and rocks and still shove bodies.
- `npm run check:backend` (takes the lock itself): world pace and worker stepP50 before/after.
  `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit each item by exact paths.
