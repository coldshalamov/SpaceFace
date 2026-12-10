# fh2-u-rock-jam: Rock Jam: plough a jam of rocks through the picket sitting behind it

- **Player gets:** An early Adventure job at the Belt: a picket sits behind a jam of rocks. Plough the jam through them, or break it with guns and throws if you do not have the Plow.
- **Design call:** The owner's favourite image delivered early, small, on the ordinary route. One authored encounter registered like the other data encounters, unlocked with the Belt opening, completable without the Plow power so no build is locked out.
- **Build:**
  1. Author the encounter in a new file following the pattern of the existing data encounters (props: a rock jam of twenty-odd rocks, a four-ship picket).
  2. Add test/u-rock-jam.test.mjs through the live encounter loader: it registers, spawns, and completes when the picket dies.
- **Files:** src/data/encounters/8300-the-rock-jam.js, test/u-rock-jam.test.mjs. **Lane:** sim.
- **Done means on:** The job appears at the Belt in a normal save and finishes by plough or by guns. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-rock-jam.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none
