# fh2-feel-swarm-curve-02: +1 Shot: parallel side-by-side bolts, like a bow loaded with three arrows

- **Player gets:** Each +1 Shot adds another bolt flying beside the others. Rank 3 is four bolts in a wall of light.
- **Feel / skill / environment:** Feel: the first level-up makes the gun visibly wider. Skill: lining up a four-bolt wall to clear a lane. Environment: a wide volley clears a row of Wasps through a gate and spans a rock for a bounce.
- **Design call:**
  - Advisor call 1: "+1 Shot (parallel side-by-side bolts, not a fan)"; "The first hand always contains +1 Shot."
  - Bolts are parallel, lateral spacing 16 WU, centred on the barrel: rank 1 = +-8, rank 2 = -16/0/+16, rank 3 = -24/-8/+8/+24; ranks 4 and 5 (five and six bolts) are in the table already. Every bolt carries full damage and every other primitive independently. Heat per shot +20% per rank (read from the table).
  - Offsets spawn as ordinary rows in the existing projectile batch; no entity per bullet.
- Save shape (engine-boot-save-input): this job changes saved data, so it carries its own migration step in `src/save/migrations.js` and a fixture under `test/fixtures/saves/`, in this same change. `test/save-shape-lock.test.mjs` (job 30) fails without them.
- **Build:**
1. attackTraits.js: emitter.parallelCount and emitter.parallelSpacing read from the table; compile lays out lateral offsets perpendicular to aim.
2. weapons.js fire path spawns the offsets as rows.
3. Delete mod_twin_mount and mod_triad_mount (the fan spread) and the twin and triad shelf cards in swarmDraft.js; mod_herald_fan stays as a gun head.
4. src/save/migrations.js: Adventure fitted traits using twin or triad convert to +1 Shot rank 1 and 2.
5. Test: rank 0..5 offsets are perpendicular to aim, heat scale, determinism.
6. Golden: this job moves Swarm replays. Run check:sim and the behaviour lock through own-tree and record only into a private folder (--dir=.devshots/lock/<job>); job 38 copies the final goldens in one commit.
- **Files:** src/data/attackTraits.js, src/systems/weapons.js, src/data/swarmDraft.js, src/save/migrations.js, test/plus-one-shot.test.mjs. **Lane:** sim
- **Deletes:** mod_twin_mount, mod_triad_mount and the twin and triad shelf rows.
- **Done means on:** The first hand offers +1 Shot; taking it widens the next volley. No flag; wired into the ordinary route.
- **Check:** node --test test/plus-one-shot.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01b, fh2-engine-boot-save-input-30-save-shape-lock
- **Wave:** 1
