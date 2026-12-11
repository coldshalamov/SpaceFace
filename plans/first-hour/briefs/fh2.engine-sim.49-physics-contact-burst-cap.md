# fh2-engine-sim-49: A wreck pile-up or a chain of crashes pays its contact work over a few ticks

- **Player gets:** A pack dying into a heap of chips and wrecks, or a thrown enemy plowing through a crowd, no longer freezes the physics tick; the crashes still crack, spark and shove, with the loudest first and the rest following within two ticks.
- **Feel / skill / environment:** Feel: heavy things collide with weight and the frame does not blink. Skill: a master who bowls a pack through a pile gets all the hits; damage-bearing contacts are never delayed or dropped. Environment: the Foundry and every Swarm arena with wrecks and rubble.
- **Design call:**
  - Evidence, nested rows of the production swarm6 bench (`.devshots/sim-bench/d-bench-hitch-0.json`): the worst step, tick 3515 at 457.8 ms, reads `physics.authority` 271.8 and `physics.worldStep` 269.6, but the nested `sg02.*` rows show Rapier's own `sg02.worldStep` max is only 69.1 ms; the 266.7 ms sits in `sg02.publish` (the post-solve pass in src/core/sg02DynamicBodyOwner.js, lines 2160-2268: contact receipts, `_applyStructuralGive`, `_stampIslandSleep`, plane and clamp, `_syncEntityFromKinematics`, `_publishTelemetry` per awake body). Other bursts on the same list: `physics.impacts.fanout` max 82.2 ms (the bus emit of every contact receipt), `sg02.contacts` 40.7, `physics.post.sweepProjectiles` 76.0. A solve cannot be cursor-sliced, and body mint and remove are already budgeted (`SG02_SYNC_NATIVE_MINT_BUDGET = 12`, `SG02_SYNC_NATIVE_REMOVE_BUDGET = 8`, the body pool in the owner); so the slice goes where work multiplies: pairs and receipts.
  - Caution stated plainly: the bench ran on a shared machine at about 3x the quiet T4 means, and report 24 pre-dates the spawn ledger (job 45, 08:30). The caps below are work-unit caps that are right whatever the machine; the gate is a fresh HEAD run of the `sg02.publish`, `physics.impacts.fanout` and `physics.worldStep` max rows.
  - Three construction steps, each a bounded rule:
    1. **Chips do not collide with chips.** A new `COLLISION_GROUP_CHIP = 0x0040` in computeCollisionGroups (sg02DynamicBodyOwner.js:6445-6465) for the tear-off chips and shards of hullFracture (the specs `tearOffSpec` returns; the builder reads that function and uses its entity type or a `spec.chip` mark): membership CHIP, filter SOLID | CRAFT | FLOOR_BODY, not CHIP and not DEBRIS-to-chip. Wrecks, payloads and thrown bodies keep colliding with everything (the verbs "throw rocks and enemies into each other" stay), and a chip still bounces off ships and walls. Today a 60-chip split creates 60 x 60 potential pairs with each other and with the wreck; this removes the quadratic part at its source, as every shipping debris system does.
    2. **Cosmetic receipts are budgeted.** `IMPACT_COSMETIC_PER_TICK = 48`. A receipt whose both endpoints are debris, chips or pickups (no ship, drone, station, rock or player) is cosmetic: only the 48 largest per tick by impulse (ties by lower pair id) reach the bus fan-out in `_emitSg02ContactImpacts` / `publishCompletedOrchardContacts`; the overflow is merged into one `physics:impact` per 160-unit cell carrying the summed impulse, so sound and sparks still read as a crunch. Every receipt with a ship, drone, station, rock or the player as an endpoint passes unbudgeted: damage, give and consequences never change.
    3. **No spread on receipts.** `this._contactImpacts.push(...stepReceipts)` (owner line ~2203) spreads an unbounded array into call arguments, which allocates and can throw on a big pile; replace with an indexed loop, and keep one reusable receipt buffer.
  - **Step 4, the per-body publish pass is bounded.** The evidence says the worst step sits in `sg02.publish`, which walks every awake body, so reducing contacts alone does not bound it. Telemetry (`_publishTelemetry`) and island-sleep stamping (`_stampIslandSleep`) run on a body cursor: at most `SG02_PUBLISH_BODIES_PER_TICK = 64` awake bodies a tick, the rest on the next tick from the saved cursor, in body-id order. Damage, structural give and the entity sync of ship, rock, player, station and wreck bodies stay unbudgeted: only telemetry and sleep stamping slice, never a consequence. Chips keep sleeping after 1 s of rest (the existing sleep rule, pinned by the test) so a pile never stays awake and never feeds the pass forever.
  - Counters: the owner records `receiptsTotal`, `receiptsCosmetic`, `receiptsMerged`, `awakeBodies`, `publishBodiesThisTick` in its diag, and exports `IMPACT_COSMETIC_PER_TICK` and `SG02_PUBLISH_BODIES_PER_TICK`, so job 51 can pin them in the budget table; a line in the test fails if a constant is removed.
  - Replay-moving (chip pairs vanish; cosmetic receipts merge); judged "plays the same": every replay deterministic run-to-run, no crash, event and population digests close. Record only into `--dir=.devshots/lock/fh2-engine-sim-49`; the lead re-records.
  - physics.js and sg02DynamicBodyOwner.js are shared: jobs 39, 40, 41 land first; commit only your hunks.
- **Build:**
1. Add the chip collision group and mark chips at their spawn in hullFracture.
2. Receipt classification, the 48 cap, the per-cell merge and the loop replacing the spread, with diag counters.
3. The body cursor for telemetry and island-sleep stamping, with the damage-bearing bodies exempt.
4. Test (test/physics-contact-burst-cap.test.mjs, new): 300 awake chips publish telemetry for at most 64 a tick and all within 5 ticks; a ship body is always published the tick it moves; a scripted 60-chip split makes zero chip-chip contacts and chip-ship contacts still occur; with 300 cosmetic receipts in one step the fan-out emits at most 48 plus one merged event per occupied cell and the summed impulse is conserved; a ship-versus-wreck receipt is never merged or dropped; the player's receipt always passes.
- **Files:** src/core/sg02DynamicBodyOwner.js, src/core/physics.js, src/systems/hullFracture.js, test/physics-contact-burst-cap.test.mjs (new). **Lane:** sim
- **Deletes:** chip-versus-chip contact pairs, the unbounded cosmetic fan-out, the spread push and the unbounded per-body telemetry and sleep-stamp pass.
- **Done means on:** Always; the only contact path.
- **Check:** one look first: `node scripts/engine/world-stills.mjs` of a 60-chip split (the wreck scene), open the PNG, and confirm the debris still reads as a crunch with chips bouncing off the hull and walls and not through each other. Then node --test test/physics-contact-burst-cap.test.mjs plus the existing physics-impact tests, through own-tree with your files; npm run -s check:sim (a moved hash is the budgeted case: name the replays); then the one number: `bench-sim-fight --scene=swarm12 --profile` rows `physics.impacts.fanout` and `sg02.publish` max, HEAD against after.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-41
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Depends on body-passes, not on sim-41 or the AI chain; commit only own hunks in the shared sg02 and physics files. Targets the recorded 457 ms step (266 ms in sg02.publish, 82 ms impact fan-out). That evidence came from a contended machine: take a fresh run first.
- **Depends on (current):** fh2-perf-body-passes

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm6 --profile (through game-lock)`
- Before number (source): sg02.publish max, physics.impacts.fanout max and steps over 33 ms, once.
- Target: Steps over 33 ms fall by at least half; publish max under 20 ms.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Changed approach

12-10 Manager P (terra, 20 min, prototype removed): the packet's "cosmetic" class is wrong for wreck-versus-wreck pairs: `src/systems/aftermathWrecks.js` `_shedImpactChips` and `src/systems/collisionConsequences.js` (Orchard pod, line-head) consume individual receipts, so dropping or merging them changes the result. The collision bit 0x0040 is already used by the floor collider (use 0x0080). DESIGN CALL: keep every gameplay receipt reaching its listener, and put the cap at the cosmetic consumer instead: `_shedImpactChips` processes at most 48 impacts per tick in ascending receipt order and folds the rest, per cell, into one weighted receipt whose chip count scales with the folded energy (chips are salvage sprays, so a pile-up of 300 contacts spawns a bounded 48-plus-cell-merge chips). The bus fan-out itself becomes a single array pass per tick. Moved replays are expected; name them.
