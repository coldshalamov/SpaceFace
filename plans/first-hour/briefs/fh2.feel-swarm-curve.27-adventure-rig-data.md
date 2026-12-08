# fh2-feel-swarm-curve-27: Adventure ship fittings hold primitive ranks

- **Player gets:** Your Adventure ship fits the same primitives as Swarm, each at a rank you bought.
- **Feel / skill / environment:** Feel: Swarm borrowed the guns; Adventure lets you own them. Skill: a rank you fitted is a rank you earned. Environment: the same ranks apply to rope and telekinesis throws in the world.
- **Design call:**
  - Advisor call 2: "Adventure uses the same primitives, cards and rank pips as Swarm. Swarm drafts them per run; Adventure buys and fits them, persistently and slowly. The compiler already counts fitted copies plus run records, so this is one system."
  - Fit record: fitted = {primitiveId: rank}, read by attackModifiersFromRun beside run.primitives. Old fittings (trait ids) convert in src/save/migrations.js (twin/triad to shot, incendiary to flame, heavy_slugs to knockback, ricochet to bounce). The separate fitted-trait path is deleted.
- **Build:**
1. pilotAdventure.js: fitted record and the compile read.
2. Migration and its test (old save loads, ranks equal the old fittings).
- **Files:** src/data/pilotAdventure.js, src/combat/adventureAttackReaders.js, src/save/migrations.js, test/adventure-rig-migration.test.mjs. **Lane:** sim
- **Deletes:** The separate fitted-trait path.
- **Done means on:** Adventure ship compile. No flag.
- **Check:** node --test test/adventure-rig-migration.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01b
- **Wave:** 3
