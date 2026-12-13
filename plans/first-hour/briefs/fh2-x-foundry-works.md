# The Foundry is a working machine from the first second of Swarm

**Player today.** Rounds 1-4, the ones every player sees, are `roomSpec('idle')` (src/data/swarmCourse.js:47-58). The new bridge
crane only appears in rounds 11 and 24 (swarmCourse.js:79, :118, and a second hard gate `wave === 11 || wave === 24` at
src/data/foundryArenaPlan.js:244). Its billet is a stock cargo pod (foundryArenaPlan.js:12). The arena reads as crates on a car park.
Target picture: .devshots/ast/imagery/target-swarm-foundry-2.png (open it) — gear-tooth escapement at the floor edge, a rail
the crane runs on, hazard paint marking where things drop, molten light under grates.

**Design call (made).**
1. The crane runs from round 1. Every ~20 s a trolley whistles across overhead, a hazard stencil lights where the billet will
   land 2 s before it drops, and the pilot can rope the billet off mid-transit (it is a real dynamic body the rope can grab).
   Kiln barks once the first time: "Mind the load, darling." Delete both round gates; the rounds keep their other differences.
2. The billet is a steel billet: a heavy glowing-edged ingot, mass-appropriate (heavier than a crate, lighter than a hull), not
   the cargo pod GLB. Use an existing ingot/slab model if one exists (git grep billet|ingot|slab in assets/ and src/data), otherwise
   a procedural box with the Foundry steel material; no new 3D pipeline work in this job.
3. The kept room gets its kill machine, "the Escapement": the existing `buildKillMachine` (src/data/environmentalMachinery.js:240)
   placed in the hall, a toothed wheel that steps on a fixed beat (click... click... CLACK) and crushes whatever is thrown into its
   teeth. Enemies thrown into it die and count as kills; the player touching it takes heavy damage. It is the room's answer to
   "where do I throw this?".
4. The start-press ram already exists in every hall round (foundryArenaPlan.js:263-296); keep it.

**Files:** src/data/swarmCourse.js, src/data/foundryArenaPlan.js, src/data/environmentalMachinery.js,
src/systems/environmentalMachinery.js, src/systems/survivalArena.js (only where the crane/billet spawn is wired), src/data/barks.js
(one Kiln line), test/foundry-works.test.mjs (drive the live Swarm course for round 1 and assert the crane cycle spawns a ropeable
billet and the Escapement exists and kills a thrown hull).

**Check** focused tests via own-tree; the job is MEANT to move Swarm replays (crane in round 1): run behaviour-lock into a private
dir (`node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<files> -- node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/foundry-works`)
and report which replays moved; do not re-record. · tier 3 · sim · 90 min
