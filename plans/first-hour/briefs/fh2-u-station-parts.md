# fh2-u-station-parts: Break a station's fuel tank and the place visibly loses what the tank did

- **Player gets:** A station part you can shoot or ram: the fuel tank blows and fuel prices climb there, and the crew runs to repair it.
- **Design call:** The room is a weapon, and places answer violence. First slice: one part (fuel tank) on one station kind. The part has hp, a visible failure, one named consequence on the station, and a repair that runs over game hours. Law and reputation use the existing crime rules.
- **Build:**
  1. New src/systems/stationParts.js with hp, failure and repair for one part.
  2. Add the tank row and its consequence to src/data/stationLife.js.
  3. Add test/u-station-parts.test.mjs: damage to zero fails the part; consequence applies; repair clears it.
  4. Save: station part state is optional with a full-hp default.
- **Files:** src/data/stationLife.js, src/systems/stationParts.js, test/u-station-parts.test.mjs. **Lane:** sim.
- **Done means on:** A station tank can be destroyed and later repaired in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-station-parts.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
