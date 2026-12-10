# fh2-u-blackout-courier: Blackout Courier: chase a fleeing courier by the wide line or the shortcut and bring back one receipt

- **Player gets:** A courier runs dark through a blackout. Catch it by matching its speed along the wide line or cutting through the shortcut, then tow it back with one honest receipt.
- **Design call:** Sustained-speed interception as a job: matched-velocity catching and tether work under time pressure. The Cracker Run guidance already shows how a chase reads; reuse its pursuit marker. One courier, two routes, one receipt.
- **Build:**
  1. Author the encounter following existing data encounters; the courier flies a fixed route and flees when approached.
  2. Add test/u-blackout-courier.test.mjs: the courier can be caught on either route and the receipt is issued once.
- **Files:** src/data/encounters/8303-the-blackout-courier.js, test/u-blackout-courier.test.mjs. **Lane:** sim.
- **Done means on:** The job can be completed on either route in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-blackout-courier.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
