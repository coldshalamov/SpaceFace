# fh2-engine-sim-29b: The combat roster follows only entities that fight, including when an entity changes type

- **Player gets:** The combat system stops tracking the hall's fixed walls; a ship that dies into a wreck still behaves right.
- **Feel / skill / environment:** Feel: wrecks stay anchors you can rope; walls stay inert. Skill: wrecks as tethers keep working. Environment: wrecks and room solids.
- **Design call:**
  - plans/first-hour/briefs/rebuild.C-system-schedule.md stage 1 and critic fix 8: the combat roster becomes an ACTIVE SET keyed by combat-relevant entities, and `ARCHIVE_TAG` (faction_archive.js:82) stops accepting bare stations. The set must follow TYPE FLIPS after spawn: `ensureCombatant` compares against `data.combatProfileId || DEFAULT_COMBAT_PROFILE_BY_TYPE[type]` (combat/runtime.js:78-81) and live flips exist at farEncounterOutcomes.js:206 (ship to wreck: profile standard_ship becomes tether_anchor, combatDefs.js:630-634), systems/world.js:4450 and :4802, and systems/missionSpawningOps.js:715. Route each through one `setEntityType(state, e, type)` that updates the sets; a test flips each case and asserts the roster rebuilds the entity.
  - Replay-exact.
- **Build:**
1. `setEntityType` and the four flip sites; combat roster on the active set; ARCHIVE_TAG change.
2. Test: each flip case; a wreck made from a ship is a tether anchor immediately.
- **Files:** src/core/entityQuery.js, src/combat/runtime.js, src/systems/faction_archive.js, src/world/farEncounterOutcomes.js, src/systems/world.js, src/systems/missionSpawningOps.js, test/combat-roster-type-flips.test.mjs (new). **Lane:** sim
- **Deletes:** The combat roster walk over all entities.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/combat-roster-type-flips.test.mjs; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-29
- **Wave:** 1

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Also carries the activity tier lists the incremental classify job (fh2-perf-classify) reads.
- **Depends on (current):** fh2-engine-sim-29

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock)`
- Before number (source): tacticalAI.classify and combat roster rows.
- Target: No regression.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 80 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
