# fh2-feel-swarm-curve-09c: The weapon-levels off switch and its dead sale path leave survivalDraft

- **Player gets:** Nothing visible; the Bench never sold weapon levels and now the code that pretended it might is gone, so the one Swarm draft is the ranked hand.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none. It removes a built-but-off switch so job 09 can retire the weapon-level data cleanly.
- **Design call:**
  - Delete `SWARM_WEAPON_LEVELS_ON_SALE` and its dead sale path in src/systems/survivalDraft.js. The switch (a const at about line 106) has been false since 11-20 and weapon levels are never sold; the dead branch (about line 1471) reads `loadout.fittings` only when it is true. Wire the deletion exactly like the Perks delete in b5d7be239e3: remove the const, collapse the `fittedIds` expression and every consumer that can only run when the switch is on, and drop the `SWARM_WEAPON_LEVELS_ON_SALE` entry from test/fixtures/off-switch-baseline.json (removal is the only direction test/no-new-off-switches.test.mjs allows; the name may stay in its FROZEN_BASELINE list, the way `SWARM_PERKS_REACH_RUN` did).
  - Keep the weapon-level DATA (swarmWeaponLevels.js, the ships read-back, the migration) for job 09, which now depends on this.
  - survivalDraft.js is dirty from another agent: run `git diff --quiet -- src/systems/survivalDraft.js` first; if dirty, commit only your hunks with `scripts/fleet/own-commit.sh`, never the whole file.
- **Build:**
1. Remove the const and the dead branch; collapse the dependent expressions.
2. Remove the baseline entry.
3. Run the swarm-depth and no-new-off-switches tests.
- **Files:** src/systems/survivalDraft.js, test/fixtures/off-switch-baseline.json. **Lane:** sim
- **Deletes:** SWARM_WEAPON_LEVELS_ON_SALE and the sale path.
- **Done means on:** Always; no switch remains.
- **Check:** node --test test/swarm-depth.test.mjs test/no-new-off-switches.test.mjs; npm run -s check:sim through own-tree.
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
