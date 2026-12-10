# fh2-u-biohazard-declare: Docking with biohazard cargo asks you to declare it

- **Player gets:** Fly into a station with a biohazard lot in the hold and the dock asks one plain question: declare it or hide it. Declaring costs time and a fee; hiding risks a scan and a fine.
- **Design call:** The sim already knows which lots are biohazard (commodityIsBiohazard) but the station, the one place the fiction never asks, stays silent. One choice at ingress, two honest outcomes, no new law system: declare = fee plus a short hold; hide = a customs scan chance that uses the existing scan rules. The prompt works on keyboard, mouse, controller and touch.
- **Build:**
  1. In src/core/dockAccess.js, when the hold has a biohazard lot, require a declare/hide choice before ingress completes.
  2. Reuse the existing customs scan and fine paths for the hide branch; do not add a second crime system.
  3. Add test/u-biohazard-declare.test.mjs through the live dock path: no lot, no prompt; a lot, a prompt; both branches resolve.
- **Files:** src/core/dockAccess.js, src/data/commodities.js, test/u-biohazard-declare.test.mjs. **Lane:** sim.
- **Done means on:** Docking with a biohazard lot in a normal run shows the question and both branches work. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-biohazard-declare.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none
