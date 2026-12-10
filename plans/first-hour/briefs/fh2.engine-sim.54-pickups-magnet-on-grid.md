# fh2-engine-sim-54: Loot magnets and pickup collection ask the grid, so a god-build kill shower costs a lookup, not a scan

- **Player gets:** The credit and ore shower from a mass kill is gathered smoothly: chips fly to the hull and are collected with no stall, however many drop.
- **Feel / skill / environment:** Feel: the payoff of a big kill is a satisfying vacuum, not a hitch. Skill: a master who clears a pack at once collects every drop. Environment: Swarm arenas and mining fields.
- **Design call:**
  - TARGET.md section 2 table row "Pickups / debris: integrate, magnet/collect radius tests, expiry (core); what a pickup grants, cargo, economy (JS)". Today physics.js counts `pickupPairChecks` and `pickupSpatialQueries` (physics.js:353-354, 396-397, 474) which is a pair walk of pickups against hulls; the pickup entities are Rapier bodies in `COLLISION_GROUP_PICKUP`, and rule I9 keeps Rapier the owner of every interacting rigid body, so this job does not move pickup motion. It moves the tests.
  - Before the swap, read the bench row `physics.post` pickups (`--scene=swarm12 --profile`, HEAD) and write the number in the commit message, so the brief states what the swap buys: the dossier has no measured pickup burst, so the value claimed is the removed pair walk and its diag counters, a bounded per-step cost that follows what is near a hull. Land only if the walk is deleted in the same change.
  - One owner per fact: the core reports expiry as a result row (`expired` pickup ids, once each) and the JS pickup lifecycle owner despawns them. The core never frees a pickup entity itself; JS owns the entity lifecycle, the core only answers 'which pickups are near which collector' and 'which have run out of life'.
  - Serial Rust chain: only one job writes engine/crowd-core at a time, in this order: 52 -> 54 -> 57a -> 57b -> 58a -> 58b. The last Build step of every job in the chain is: update to the tip of master, rebuild the wasm from that tip (`cargo build --target wasm32-unknown-unknown --release`) and commit that binary; never carry a wasm built on a branch, because a binary cannot be merged.
  - Build: one core call per step, `cc_pickup_scan(player_count)` (Rust; takes the collector list the JS writes into a small column: id, x, z, magnet radius, collect radius, ordered by collector id) that, using the pickup rows and the grid, writes per pickup the nearest collector within each radius (lower collector id on ties), and the expired-id list by `life`, all in ascending pickup entity id (the order contract of job 52). JS reads the result rows: `magnetPull` pairs and `collected` events in ascending pickup spawn order and applies the grant exactly as today (cargo, economy, events stay JS). The pair walk and its diag counters are deleted.
  - Time-sliced by construction: only pickups in cells within `max(magnet radius)` of any collector are tested, so cost follows what is near a hull, not what exists; no cursor needed because the per-step work is bounded by the radius.
  - Deterministic: f64, pairs ordered by (pickup spawn order, collector id); no random draws. Replays stay exact if the test set is identical (it is: same radii, same distance metric), else "plays the same".
- **Build:**
1. Rust `cc_pickup_scan` with the collector column, tests against a brute-force walk.
2. JS call in the physics post phase replacing the pair walk; delete `pickupPairChecks` and `pickupSpatialQueries` and the code that fed them.
3. Last step: update to the tip of master, rebuild and commit the wasm from that tip.
4. Test (test/pickup-scan-grid.test.mjs, new): 500 pickups and 3 collectors give the same collected set and pull pairs as the old walk; a pickup between two collectors goes to the lower id; expired pickups report once and are despawned by the JS lifecycle owner, never by the core.
- **Files:** engine/crowd-core/src/lib.rs, engine/crowd-core/src/tests.rs, src/core/crowdCore/crowd_core.wasm, src/core/crowdCore/loader.js, src/core/physics.js, test/pickup-scan-grid.test.mjs (new). **Lane:** sim
- **Deletes:** the pickup pair walk and its diag counters in physics.js.
- **Done means on:** Always; the only pickup test.
- **Check:** cargo test; node --test test/pickup-scan-grid.test.mjs via own-tree; npm run -s check:sim; bench `--scene=swarm12 --profile` row `physics.post` (pickups) HEAD against after.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-52, fh2-engine-sim-53a
- **Wave:** 3

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Loot magnets query csrGrid in JS; no Rust edit.
- **Depends on (current):** fh2-engine-sim-a1-land-pr1365-grid

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --load=god --profile`
- Before number (source): God-scene pickup row ms, once.
- Target: Row at most half of before.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 80 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
