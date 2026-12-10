# fh2-u-ore-purity-refined-goods: Pure ore refines better, and refineries post contracts for refined goods

- **Player gets:** Sorting one kind of ore into a batch refines to a better yield, and a refinery posts a standing job asking for the refined goods, so ore means more than a raw sale.
- **Design call:** Purity is a cargo quality on a lot (single-ore batches score high), never a rate-per-minute screen (R9). The claim refinery already refines at a fixed rate; purity scales the yield. A station-posted supply job asks for a quantity of refined goods and pays above market. No shipboard refinery in this job.
- **Build:**
  1. In src/systems/mining.js stamp a purity on a lot from how single-ore the batch is.
  2. In src/systems/claims.js let the refinery scale yield by purity.
  3. In src/systems/missions.js add one industry-supply job type a refinery station posts.
  4. Add test/u-ore-purity-refined-goods.test.mjs: pure beats mixed; the job completes on delivery.
- **Files:** src/systems/mining.js, src/systems/claims.js, src/systems/missions.js, test/u-ore-purity-refined-goods.test.mjs. **Lane:** sim.
- **Done means on:** A normal save shows a better refined yield from pure ore and a refinery supply job on the board. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-ore-purity-refined-goods.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
