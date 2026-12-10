# fh2-u-fourth-toll: Fourth Toll: a place whose whole drama is life without a firefight

- **Player gets:** A toll gate with queues, fees, waiting and refusal. Nothing is shot at; the world runs whether you do anything or not, which makes shooting mean more elsewhere.
- **Design call:** Non-combat pressure: the queue is a line of real ships, the fee is a plain number, refusal is a gate that stays shut. You can pay, wait, or leave. No combat system added.
- **Build:**
  1. Author the toll scene with a ship queue and a gate following existing data encounters.
  2. Add test/u-fourth-toll.test.mjs: paying opens the gate; waiting advances the queue.
- **Files:** src/data/encounters/8306-fourth-toll.js, test/u-fourth-toll.test.mjs. **Lane:** sim.
- **Done means on:** The toll scene runs in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-fourth-toll.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
