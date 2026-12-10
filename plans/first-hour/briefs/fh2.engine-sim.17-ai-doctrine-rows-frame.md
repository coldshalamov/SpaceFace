# fh2-engine-sim-17: Doctrine enemies think on the core, seeing everything they used to see

- **Player gets:** Brawlers, Bastions and gunners in Swarm choose targets and cover as before while the thinking cost drops again.
- **Feel / skill / environment:** Feel: unchanged enemy character, more headroom. Skill: the same targets, hazards and tethers matter to enemy choices. Environment: enemies still use hazard cover and respect your rope.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md stage 1b (critic fix 15 splits stage 1 into 1a pack kinds, done by PR 1365, and 1b doctrine kinds, about 10 h, here split into jobs 17-21). This job: doctrine kinds become core rows and `frameFor(row)` builds the pooled perception frame.
  - Critic fix 6: a ships-only frame breaks doctrines and outside callers. `frameFor` fills (a) SHIP contacts from the ship grid within sensor radius, row or not (target picking must cover raided haulers, law hulls and the player), written into pooled POOLED_SENSOR_CONTACT records with copySensorContactFields; (b) the nearest HAZARD contacts from the hazard layer; (c) TETHER contacts from the attachments index (combatDoctrine.js:747, 757, 773, 2277-2289); (d) fortify OBJECTIVE contacts (:349, aiPorts.js:1920).
  - Critic fix 7: the hazard layer is the versioned static grid PLUS a per-tick insert of non-ship dynamic bodies (rocks, wrecks, containers: physicsDynamics, about 70 at swarm12), not only `physicsStaticVersion` bodies. Fast bodies above 120 WU/s stay in their own list.
  - Critic fix 17: `liveFrameFor` and `aiSensors.frameFor` stay on the old sensor frame for outside callers (nemesis.js:150, 325 and counterplay/live.js:113 call `frameFor` and read visible, valid and confidence; redKite.js:234 and ilexArk.js:289 feed the ManeuverPlanner). The facade keeps `frameFor` until stage 4 (job 26). Rows call `stepCombatDoctrine` (job 16) with the pooled frame.
  - Admission rule: the row table keys off src/data/enemyJobs.js brain tier (critic fix 18), not a second list. Non-row kinds keep running through the stack, so this job can land while jobs 18-22 are open; the early-out in tacticalAI skips the stack only for rows.
  - Replay-moving (14 Swarm replays); judged "plays the same" by job 15's gate; the lead re-records after.
  - Fence (critic): the Adventure stack path stays alive by row admission by brain tier (src/data/enemyJobs.js), not a flag; a ship that is not a row runs the stack exactly as before, and the stack class is deleted in job 28. Wave 1 because it is the cheapest large AI step and must not wait for the projectile chain (job 14 now waits for this job, since both edit perception.js and tacticalAI.js).
- **Build:**
1. worldView.frameFor with the four contact sources and the dynamic-body hazard insert; behaviour table rows for the doctrine kinds in src/data/aiBehaviours.js (same phase and telegraph names).
2. Row admission by brain tier; early-out for rows in tacticalAI; call stepCombatDoctrine per row on its think slot.
3. Test: a row and a stack ship given identical contacts choose the same target and doctrine phase for 300 ticks; hazard cover sees a moving rock; a tether contact changes a doctrine choice.
- **Files:** src/ai/core/brain.js (from fh2-engine-sim-16b), src/ai/core/worldView.js (from fh2-engine-sim-16b), src/ai/core/geometry.js (from fh2-engine-sim-16b), src/data/aiBehaviours.js (from fh2-engine-sim-16b), src/data/enemyJobs.js, src/systems/tacticalAI.js, src/ai/perception.js, test/ai-core-doctrine-rows.test.mjs (new). **Lane:** sim
- **Deletes:** Starts removing the stack from doctrine kinds; the stack class goes in job 28.
- **Done means on:** Doctrine kinds in Swarm rounds 1-12 run as rows on the default route. No flag, no default-off switch.
- **Check:** node --test test/ai-core-doctrine-rows.test.mjs; node scripts/engine/ai-event-gate.mjs; bench swarm12 reads tacticalAI; lock into a private dir. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-17), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 90 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-15, fh2-engine-sim-16, fh2-engine-sim-16b
- **Wave:** 1

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** This is where the 4.3 ms AI row actually drops: doctrine enemies on rows. The 17-22b group shares one number.
- **Depends on (current):** fh2-engine-sim-15, fh2-engine-sim-16, fh2-engine-sim-a1-land-pr1365

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock)`
- Before number (source): tacticalAI plus tacticalAI.pack ms per step, best of 3.
- Target: Falls toward 1.5 ms by sim-22b (rebuild.A estimate 1.2-1.8).
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
