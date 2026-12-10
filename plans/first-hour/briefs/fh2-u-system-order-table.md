# fh2-u-system-order-table: A reordering that breaks the update order fails naming the broken rule

- **Player gets:** Nothing a player sees changes; a developer who moves a system out of order gets a failing test that names the rule instead of a moved replay hash with no explanation.
- **Design call:** The order rationale is prose comments in the registry. Convert it into an asserted ORDER_CONSTRAINT table and a test that checks the live order against it. The conversion must not reorder any system: the replays must not move.
- **Build:**
  1. Turn the comment rationale in src/core/registry.js into an ORDER_CONSTRAINT table.
  2. Add test/system-order-constraints.test.mjs asserting every constraint against the registered order.
- **Files:** src/core/registry.js, test/system-order-constraints.test.mjs. **Lane:** sim.
- **Done means on:** The test passes on the current order and fails when two constrained systems are swapped in a fixture. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/system-order-constraints.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none
