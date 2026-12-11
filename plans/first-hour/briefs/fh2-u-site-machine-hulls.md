# fh2-u-site-machine-hulls: Your site machines can be shot: machines get hulls

- **Player gets:** Raiders can wreck the machines on your asteroid works, so turrets, walls and escorts mean something, and a wrecked machine needs repair before it runs again.
- **Design call:** Machines are unattackable today, so defence is decorative. Give each SITE_MACHINES row an hp and a repair cost, route raid damage to it through the ordinary damage path, and make a destroyed machine go offline (not vanish) until repaired. Raids stay Swarm rounds on your own ground.
- **Build:**
  1. Add hp and repairCost to the machine rows in src/data/sites.js.
  2. In src/systems/asteroidSites.js apply hits to the machine, take it offline at zero, and repair for credits at the site.
  3. Add test/u-site-machine-hulls.test.mjs: damage drops hp; zero goes offline; repair restores.
  4. Save: a saved site without hp loads at full hull (migration default).
- **Files:** src/data/sites.js, src/systems/asteroidSites.js, test/u-site-machine-hulls.test.mjs. **Lane:** sim.
- **Done means on:** In a normal save a machine takes raid damage, goes offline, and can be repaired; an old save loads with full hulls. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-site-machine-hulls.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none

## Changed approach

Terra's first run stopped with no change (12-11): the live site raid (`beltEmpireSystem.js` ~703-725, `raidWorstGuardedRock`) only deducts stock, so machine hulls have nothing to receive hits and no repair action exists in `asteroidScreen.js`. Split before building: (1) a prerequisite job makes a site raid a real Swarm encounter with a combat entity per machine record; (2) the repair interaction in the site screen; (3) this job's hull persistence and migration. Do not build this job until (1) is written and landed.
