# fh2-feel-swarm-curve-27: Adventure ship fittings hold primitive ranks

- **Rebased on b5d7be239e3:** Corrected for the landed code: Adventure already compiles fitted traits through the same attack compiler, and the ranked cards are Swarm-only (nodeAvailableInDoor swarmOnly). +1 Shot IS the Twin Mount trait now (maxRank 3), so no fitted-rank record is needed for it: a fitting is a trait id and a rank, Twin Mount to rank 3 for Adventure, Bank Shot, Piercing Core and Incendiary Payload likewise. Triad Mount converts to Twin Mount rank 2 (job 09b). The only new thing here is the persistent purchase and fit of a rank (the fit record beside the traits) and moving the Adventure single-use nodes (gunner_ricochet, bruiser_heavy_slugs, rigger_long_reel, conjurer_wide_mind) onto fitted ranks so job 01b's duplicates can leave Adventure. There is no run.primitives to read beside.
- **Player gets:** Your Adventure ship fits the same primitives as Swarm, each at a rank you bought.
- **Feel / skill / environment:** Feel: Swarm borrowed the guns; Adventure lets you own them. Skill: a rank you fitted is a rank you earned. Environment: the same ranks apply to rope and telekinesis throws in the world.
- **Design call:**
  - Advisor call 2: "Adventure uses the same primitives, cards and rank pips as Swarm. Swarm drafts them per run; Adventure buys and fits them, persistently and slowly. The compiler already counts fitted copies plus run records, so this is one system."
  - Fit record: fitted = {primitiveId: rank}, read by attackModifiersFromRun beside the pilot node counts. Old fittings (trait ids) convert in src/save/migrations.js (twin/triad to shot, incendiary to flame, heavy_slugs to knockback, ricochet to bounce). The separate fitted-trait path is deleted.
- Save shape (engine-boot-save-input): this job changes saved data, so it carries its own migration step in `src/save/migrations.js` and a fixture under `test/fixtures/saves/`, in this same change. `test/save-shape-lock.test.mjs` (job 30) fails without them.
- **Build:**
1. pilotAdventure.js: fitted record and the compile read.
2. Migration and its test (old save loads, ranks equal the old fittings).
- **Files:** src/data/pilotAdventure.js, src/combat/adventureAttackReaders.js, src/save/migrations.js, test/adventure-rig-migration.test.mjs. **Lane:** sim
- **Deletes:** The separate fitted-trait path.
- **Done means on:** Adventure ship compile. No flag.
- **Check:** node --test test/adventure-rig-migration.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01b, fh2-engine-boot-save-input-30-save-shape-lock
- **Wave:** 3
