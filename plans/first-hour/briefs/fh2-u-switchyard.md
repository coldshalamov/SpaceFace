# fh2-u-switchyard: The Switchyard: an inhabited freight district whose working freight and traffic you can interrupt

- **Player gets:** Tethys has a freight yard with cranes, shuttling freight and crews. Help it, hinder it, or rob it; the yard keeps working whether you do or not.
- **Design call:** The environmental machinery already tries to bind a native "tethysSwitchyard" system that nothing registers. Register it: one yard with a few real moving freight bodies on rails, a crew that reacts, and traffic that queues. Interrupting it has an effect the yard visibly reacts to.
- **Build:**
  1. Register the tethysSwitchyard system the machinery file already looks for.
  2. Add its rail and freight rows in src/data/environmentalMachinery.js.
  3. Add test/u-switchyard.test.mjs: the yard runs idle; an interruption stops one rail and the queue builds.
- **Files:** src/systems/environmentalMachinery.js, src/data/environmentalMachinery.js, test/u-switchyard.test.mjs. **Lane:** sim.
- **Done means on:** The yard runs in Tethys in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-switchyard.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
