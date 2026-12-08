# fh2-converge-det-math-delete: The unused fdlibm math module is deleted

- **Player gets:** Nothing changes; 2,200 lines nobody imports stop being shipped, scanned and ratcheted.
- **Feel / skill / environment:** n/a (backend). Determinism rests on `state.rng` and the fixed step, not on this module.
- **Design call:** Converge packet D-S4. Delete `src/core/detMath.js` (1,530), the det-math rewrite script in `scripts/engine/` (`det-math-c*.mjs`), `scripts/engine/det-math-bench.mjs`, `test/det-math.test.mjs`, and the trig scan and `trigTotal` ratchet in `scripts/check-arch.mjs` / `ratchets.json:83` with their check-arch test cases. The doc lines `TARGET.md:35-36` and `INVARIANTS.md:103` are a lead edit: leave them and list them in the report.
- **Build:** 1. Grep proves zero importers of `detMath` in `src`. 2. Delete the files and the ratchet. 3. Run check-arch tests.
- **Files:** `src/core/detMath.js`, the det-math rewrite script in `scripts/engine/` (`det-math-c*.mjs`), `scripts/engine/det-math-bench.mjs`, `test/det-math.test.mjs`, `scripts/check-arch.mjs`, `ratchets.json`, the check-arch test. **Lane:** sim
- **Deletes:** ~2,210 lines and the trig ratchet.
- **Done means on:** `npm run -s check:sim` and check-arch pass with the module absent.
- **Check:** node --test on the check-arch test; npm run -s check:sim.
- **Budget:** 30 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 2
