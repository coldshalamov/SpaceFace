# fh2-feel-swarm-curve-06: Plating, Shield, Strong Mind, Wide Mind, Long Reel and Rapid Fire as ranks

- **Player gets:** Not every power is a gun: more hull, a bigger shield, a stronger telekinesis, a longer rope, a faster trigger.
- **Feel / skill / environment:** Feel: you get tougher as you get wilder. Skill: a thrower build stacks Mind and Reel. Environment: Wide Mind boxes a whole pack; Strong Mind throws them harder.
- **Design call:**
  - All numbers are read from the table (job 01). This job wires each rank to its single existing reader: hull max, shield, telekinesis level table, line reach, weapon cooldown.
  - Strong Mind walks the existing 5-row telekinesis table and replaces the dead Gravity Storm reference.
- **Build:**
1. Apply each rank through its one reader (find each with git grep first and list them in the report).
2. Delete GRAVITY_STORM_NODE_ID in telekinesis.js; delete the plated_hull and gun_cycler passives from swarmDraft.js and their readers.
3. Tests per row.
4. Golden: this job moves Swarm replays. Run check:sim and the behaviour lock through own-tree and record only into a private folder (--dir=.devshots/lock/<job>); job 38 copies the final goldens in one commit.
- **Files:** src/data/telekinesis.js, src/data/swarmDraft.js, src/systems/runSession.js, src/systems/weapons.js, test/swarm-nongun-ranks.test.mjs. **Lane:** sim
- **Deletes:** Gravity Storm reference, plated_hull, gun_cycler.
- **Done means on:** These cards appear in the hand and change hull, shield, powers, rope. No flag; wired into the ordinary route.
- **Check:** node --test test/swarm-nongun-ranks.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-04
- **Wave:** 1
