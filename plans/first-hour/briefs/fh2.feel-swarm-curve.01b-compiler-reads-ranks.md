# fh2-feel-swarm-curve-01b: The gun compiles from ranks; the folded pilot nodes and the ricochet branch leave

- **Player gets:** Ranks you hold change the spec your gun fires from, and the old single-use nodes are gone because ranks replace them.
- **Feel / skill / environment:** Feel: nothing is special-cased, so every combination just works. Skill: ranks stack past one copy, so building deep pays. Environment: bounce now rides on one rule that rope and telekinesis throws reuse later.
- **Design call:**
  - Advisor call 1: "Kept: the 5 two-branch pilot evolutions stay as capstones." Each rank scores one point to its table branch, so branchPointsFrom(run.primitives) is ADDED to the old node points for the evolution gates in pilotTree.js; no evolution becomes harder to reach than today.
  - attackModifiersFromRun (src/combat/adventureAttackReaders.js) reads run.primitives and emits stacked trait ranks into compileAttackSpec. Maximum ranks follow SWARM_RANK_CAP. The one-copy limits that block a second copy of a stacking trait are removed.
  - The weapons.js ricochet branch (gunner_ricochet, about lines 3885-3897) is replaced by the spec bounce rule: a bolt reflects off a surface r times (reflect about the normal, speed kept, no damage loss). Every bounce emits the event projectile:bounced {x, y, nx, ny, weaponId, rank} for render (job 08) and audio (job 07).
  - The single-rank nodes gunner_ricochet, bruiser_heavy_slugs, rigger_long_reel, conjurer_strong_mind, conjurer_wide_mind leave pilotTree.js and pilotLive.js; the save migration from job 01 converts held ones.
- **Build:**
1. attackTraits.js and adventureAttackReaders.js: read the table, stack traits, lift the one-copy limits.
2. weapons.js: spec bounce rule plus the projectile:bounced event; delete the gunner_ricochet branch.
3. pilotTree.js and pilotLive.js: delete the five nodes; evolution gates add branchPointsFrom.
4. One test takes a run holding only table ranks and reaches a capstone evolution through the gate; plus bounce count and event shape.
5. Golden: this job moves Swarm replays. Run check:sim and the behaviour lock through own-tree and record only into a private folder (--dir=.devshots/lock/<job>); job 38 copies the final goldens in one commit.
- **Files:** src/data/attackTraits.js, src/combat/adventureAttackReaders.js, src/systems/weapons.js, src/data/pilotTree.js, src/data/pilotLive.js, test/swarm-primitives-compile.test.mjs. **Lane:** sim
- **Deletes:** gunner_ricochet and its weapons.js branch, the four other folded pilot nodes, and the one-copy blocks for stacking traits.
- **Done means on:** Taking a bounce or pierce rank changes the player gun on the very next shot. No flag; wired into the ordinary route.
- **Check:** node --test test/swarm-primitives-compile.test.mjs test/swarm-primitives.test.mjs test/pilot-tree-no-dead-cards.test.mjs; npm run -s check:sim through own-tree (record privately)
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01
- **Wave:** 1
