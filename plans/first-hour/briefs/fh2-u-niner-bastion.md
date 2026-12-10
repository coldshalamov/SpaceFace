# fh2-u-niner-bastion: Niner Bastion: a finite standing army at a known place whose strength you can wear down

- **Player gets:** A garrison with a countable number of ships at a known address. Each patrol you destroy is gone until reinforcements arrive through a gate, so war has a place you can go and chip away at.
- **Design call:** Killed ships stay dead until a replacement arrives (R16). The bastion keeps a strength number the chart shows as ships left; reinforcement is slow and visible. It is a finite pool, not a spawner.
- **Build:**
  1. Add the bastion place and its strength to src/data/sectorVisualProfiles.js and src/systems/factions.js.
  2. Reinforce one ship per game hour through a gate.
  3. Add test/u-niner-bastion.test.mjs: kills lower the strength; reinforcement raises it slowly.
- **Files:** src/data/sectorVisualProfiles.js, src/systems/factions.js, test/u-niner-bastion.test.mjs. **Lane:** sim.
- **Done means on:** The bastion can be worn down in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-niner-bastion.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
