# Swarm keeps its three physical rooms; law-only rooms and the scored ruleset leave with a save migration

**Player gets.** Swarm is one clear course of physical rooms; old profiles, checkpoints and share codes still load.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

6. **Rooms and Gauntlet.** Ruling 444–445 sanctions removal from Swarm. Do one coherent Swarm cut before deck and boss edits. Cinder Sluice, Storm Lattice, Asteroid Mill and The Hive reach `data/swarmLadder.js:83–106`, `data/survivalWaves.js:1105–1128`, `systems/survivalCircuit.js:176–205`, the lab allowlist, stage sets and wave materialization. The file list misses `data/arenaModuleLibrary.js:26–29,114–118`, `data/survivalArenas.js:14,71`, `systems/swarmArena.js:111,201,617` and `render/lawArenaDressing.js:43`. Preserve Adventure's Ceres current and contract (`data/adventureArenaSites.js:42–47`, `systems/adventureArenaSites.js:209–217`, `systems/environmentalMachinery.js:97`). Remove the specific `scored` ruleset and its exclusive branches including `systems/survivalEndless.js:21–25`, `systems/capitalBossRuntime.js:457,480` and `core/physics.js:2090`. Keep block/trial/shared courses and Swarm's Regent. No text-wide deletion.

   **Migrate the right store.** `save/saveSystem.js:4430–4442,11123–11127` suppresses campaign writes during survival. Normalize old room/ruleset IDs at `systems/survivalRecords.js:876–917,990–1006,1283–1296` and remembered door picks at `data/swarmDoorRound.js:46–49`. Preserve earned stars, hull, gun, ranks, pilot points, bank and history. Remap playable checkpoints to a surviving course with a valid wave and seed, discard incompatible live room state, and handle obsolete share codes explicitly (`core/runShareCode.js:347–356,453–458`). Use an old profile and resume fixture. Do not bump Adventure save version solely for this.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-swarm-rooms-cut; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 3 · seat Opus

**Files:** src/data/swarmLadder.js, src/data/survivalWaves.js, src/systems/survivalCircuit.js, src/data/arenaModuleLibrary.js, src/data/survivalArenas.js, src/systems/swarmArena.js, src/render/lawArenaDressing.js, src/systems/survivalEndless.js, src/systems/survivalRecords.js, src/data/swarmDoorRound.js, src/core/runShareCode.js (plus the live callers the design call names; list every file you touch in your report)
