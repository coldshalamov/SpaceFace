# fh2-engine-sim-11: A bolt is a row in a table, not a whole entity

- **Player gets:** Four hundred bolts on screen cost a fraction of what they do now; the god build's wall of shots holds frame rate.
- **Feel / skill / environment:** Feel: shots stack to a screen-filling wall without lag. Skill: stacking +1 Shot, bounce and pierce is rewarded, never punished. Environment: bolts ricochet off Foundry walls and plates at the same cost as flying free.
- **Design call:**
  - FINDING that corrects fh2-feel-swarm-curve-13 ("bullets already are rows"): they are not. Each bolt is a full entity from `helpers.spawnEntity({type: 'projectile', ...})` (weapons.js:2467) with an id, entity-index membership, a transform binding and journal records; only its flight arithmetic runs in the parity-locked kernel `flyBatch`/`cc_fly_batch` over scratch columns. Advisor call 1: "This needs a pooled projectile core with no entity per bullet."
  - New `src/core/projectileStore.js`: typed columns (x, z, vx, vz, prevX, prevZ, life, radius, damage, team, owner, weaponIndex, flags, pierceLeft, bounceLeft, foldCount, spawnTick) of capacity 512 with a free list, a stable iteration order (ascending slot, slots reused lowest-first so order is deterministic), and a generation counter per slot so a hit record names `slot:generation`. The kernel `flyBatch` runs over the store columns directly (no copy into scratch). Plain bolts and lasers only: missiles, torpedoes, mines, optic children and anything Massline-tetherable stay entities (they home, carry tether data, or have bodies).
  - This job builds the store, its flight step and its unit tests, and wires the flight step into the physics post phase beside the entity path, with spawn still creating entities. Jobs 12-14 move the rest; the old path is deleted in job 14 so the game never carries two bolt systems. Cap behaviour: capacity 512 > the 400 live cap, and the cap/fold rule stays curve-13's (fold at spawn into the youngest row).
  - Moves replays (entity ids no longer consumed per bolt in job 13). Chain: this and jobs 12-14 form one dependsOn chain after fh2-feel-swarm-curve-38.
  - This is ONE branch and ONE PR (jobs 11, 12, 13, 14, 14b, 14c, one commit each); nothing merges before 14c, so jobs 11-13 are unmerged until then, not default-off code; the lead lands the PR with the plumbing merge. Seat devin-lane2 so the VM lane builds the branch.
- **Build:**
1. Write projectileStore.js with alloc, free, iterate, generation and `flyStore(dt)` calling flyBatch on the columns; a determinism test over 10,000 spawn/free cycles.
2. Temporary parity test: the same 200 bolts flown through the store and through the entity path end at bit-identical positions after 60 ticks. Job 12 deletes this dual-path test as soon as the sweep runs on the store, so no test that needs both paths survives.
3. Wire `flyStore` into physics.post next to the existing entity flight (no producer yet; job 13 adds it).
- **Files:** src/core/projectileStore.js (new), src/core/projectileFlight.js, src/core/physics.js, src/core/crowdCore/loader.js, test/projectile-store.test.mjs (new). **Lane:** sim
- **Deletes:** Starts the deletion of the scratch-column copy in physics; the entity bolt path is deleted in job 14.
- **Done means on:** Unmerged until 14c (one PR); then The store flies on the ordinary route once job 13 lands; no flag at any step. No flag, no default-off switch.
- **Check:** node --test test/projectile-store.test.mjs; node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/fh2-engine-sim-11 (moves are recorded privately; the lead re-records). Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-11), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 90 minutes. **Seat:** devin-lane2
- **Depends on:** fh2-feel-swarm-curve-38, fh2-engine-sim-09, fh2-engine-sim-44, fh2-feel-swarm-curve-02, fh2-feel-swarm-curve-03, fh2-feel-swarm-curve-06
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Dependencies on sim-44 and sim-39 removed. State the fold-at-cap rule against a capacity of 1024 (RENDER_PROJECTILE_CAPACITY is 4096, sim-47 plans 2000-bolt volleys). Store columns are views onto the lane core fly columns so flyBatch needs no copy. Land per job when green and wired in, not as one unmerged branch.
- **Depends on (current):** fh2-feel-swarm-curve-38, fh2-engine-sim-09, fh2-feel-swarm-curve-02, fh2-feel-swarm-curve-03, fh2-feel-swarm-curve-06, fh2-engine-sim-39, fh2-engine-render-sim-garbage

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --load=god --gate=12`
- Before number (source): God-scene mean ms per tick and allocBytesPerTick god row, once.
- Target: Allocation per tick lower (commit --lower) and no mean regression.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Changed approach

12-10 23:55 (Manager P, terra, 3 min, nothing committed): the job as written builds a store with no producer ("job 13 adds it") and the old entity path dies in job 14, so under the wired-in gate it cannot land alone: weapons.js spawn, projectileFlight hit resolution and projectileDrawFrames all still read projectile entities. Needs a lead call: either merge 11-14c into ONE end-to-end job (store, spawn, sweep, draw, old path deleted; about 180 minutes, builder plus one refutation), or make job 11 land the store with the PLAIN-BOLT spawn path moved and the entity path kept only for non-plain projectiles. Do not rerun as written.

## Lead call, run as ONE chain (12-11, Manager P2)
Jobs 11, 12, 13, 14 run back to back as one chain by consecutive builders. Review and the wired-in gate apply at the END of 14 (plain bolts and lasers spawn as store rows, fly, sweep and are read from the store; the entity bolt path is deleted). Jobs 11 to 13 commit as they finish but are not judged alone: if the chain cannot finish, ALL of its commits are reverted. 14 no longer depends on 17 (AI doctrine): perception.js only needs to read bolts from the table. 14b and 14c follow if time allows.

## Changed approach 2 (12-11 08:45, P2): jobs 11, 12 and 13 merge into ONE end-to-end job (this one)
Terra refused the staged version (store without producer is unwired; a producer without sweep and draw readers makes shots invisible and harmless). So THIS job does all of 11, 12 and 13 together for PLAIN BOLTS AND LASERS in one commit, wired end to end, with budget 150:
1. `projectileStore.js` (columns, free list, generations, flyStore over the lane core fly columns).
2. Producer: `weapons.js` spawns plain bolts and lasers as store rows (no entity id). Everything else (missiles, torpedoes, mines, optic children, anything Massline-tetherable) stays an entity.
3. Sweep: bolt collision in `physics.js`/`projectileFlight.js` runs over the store (hits name `slot:generation`), feeding the same damage/hit events the entity path fed.
4. Readers needed for the ordinary route to look and play the same: `projectileDrawFrames.js` (or whatever the render packet reads) and the hit/damage consumers read store rows for these bolts.
5. The entity path for plain bolts is deleted in the same commit (no second bolt system). Job 14 then moves the remaining readers (mines, stunt evidence, perception, killReplay, tacticalAI) and deletes leftovers; jobs 12 and 13 are closed by this job.
The only way this lands is whole. If the builder cannot finish within budget it reverts its own hunks and writes down exactly which of the five parts is done.

## Changed approach 3 (12-11 08:55, P2): terra refused the end-to-end version too (3 stops, no code; hit listeners, bounce and pierce resolve bolts through state.entities)
The chain is sliced so that EVERY slice is wired and keeps the game playing: slice 1 = fh2-engine-sim-11a (flight state lives in persistent store columns; bolts stay entities). Later slices (separate jobs, written after 11a lands): bolts lose their entity id; the sweep and draw read rows; readers move. Jobs 11, 12, 13 as written are superseded by that sequence and stay open only as the umbrella: do not run them.
