# fh2-engine-sim-39: The unused second physics integrator is deleted

- **Player gets:** Nothing visible; one physics owner remains, with 1,000 fewer lines to maintain and no switch that could change a body's integrator.
- **Feel / skill / environment:** Feel: unchanged. Skill: unchanged. Environment: unchanged.
- **Design call:**
  - plans/first-hour/briefs/rebuild.B-body-authority.md stage 1a and critic (B3 delete; the critic keeps this as one of three jobs that can land now). `coreFreeFlight.js` (493 lines), `engine/crowd-core/src/flight.rs` (434) and the block at physics.js:1636-1975 sit behind `SF_PHYS_CORE=1` (off). Its admission check (physics.js:1709, 1924) rejects every body `mayRapierIslandSleep` accepts (sg02DynamicBodyOwner.js:140-162), so on swarm12 it would take about zero of 92 dynamic bodies. Rapier owns every interacting rigid body (I9); no body changes integrator.
  - Delete hooks at physics.js:683-684, 773, 804, 831, 857, 1200, 1212, 1497-1503, 1577, 3254-3278 and the helpers coreFlightResync through coreOwnerBoundIds (about 3438-3560), the `SF_PHYS_CORE` env path and its JS twin; the crowd core keeps the projectile kernel (cc_fly_batch) and brood rows, untouched. The lead strikes "the SF_PHYS_CORE ... env paths" from engine.phys-delete-custom-backend.
  - Replay-exact (the path never ran).
  - Kernel guard: `cc_fly_batch` (the projectile flight kernel the bolt store of job 11 uses) is defined in engine/crowd-core/src/lib.rs:1014; flight.rs holds the free-flight module only (its header refers to cc_fly_batch only for its step convention). Before deleting flight.rs, grep lib.rs for every `mod flight` / `flight::` use, remove only those, and keep `cc_fly_batch` and the brood rows byte-for-byte. If the wasm cannot be rebuilt on this machine, delete only the JS side and the `mod` line and leave flight.rs for the next wasm build.
  - Serial on scripts/bench-sim-fight.mjs: this job runs after the previous bench-editing job in the chain 05, 09, 15, 39, 40 so the file has one writer.
- **Build:**
1. Delete the files and hooks; delete the Rust module and rebuild the wasm only if the toolchain is available, else leave flight.rs deletion for the next wasm build and say so (the JS never loads it).
2. git grep for each deleted symbol and attach empty results.
- **Files:** src/core/crowdCore/coreFreeFlight.js, engine/crowd-core/src/flight.rs, engine/crowd-core/src/lib.rs, src/core/physics.js, src/core/simCoreFlags.js, scripts/bench-sim-fight.mjs, test/core-free-flight-parity.test.mjs, test/core-free-flight-roster.test.mjs, test/core-free-flight-save.test.mjs. **Lane:** sim
- **Deletes:** coreFreeFlight.js, flight.rs, SF_PHYS_CORE and the physics.js hooks.
- **Done means on:** Deleted; nothing to switch. No flag, no default-off switch.
- **Check:** node --check on edited files; node --test test/physics*.test.mjs through own-tree; npm run -s check:sim (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-15
- **Wave:** 1

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** No dependency on sim-15: the edge existed only because both edited bench-sim-fight.mjs, now fixed by bench-rows. Head of the crowd_core.wasm serial chain; the Rust flight.rs deletion is optional if the toolchain is missing.
- **Depends on (current):** none

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check`
- Before number (source): Hashes at HEAD.
- Target: Replay-exact; dead SF_PHYS_CORE integrator gone.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 80 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
