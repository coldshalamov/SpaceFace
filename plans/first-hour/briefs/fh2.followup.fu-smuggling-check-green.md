# fu-smuggling-check-green: the smuggling authority check seeds today's ships and prices, and fails when the dual-hold guard breaks

- **Player gets:** Nothing visible. The economy check that proves a smuggler ship with two hidden holds still only hides 20% (max, not additive) now actually proves it, instead of passing vacuously.
- **Design call (verified at HEAD):** `scripts/check-economy-smuggling-authority.mjs` seeds `ship_mule` (:67, :71), which today has one cargo slot (`src/data/ships.js:138`), so the second hold is silently dropped and the `hiddenCargoPct == 0.20` assert (:72) passes even if the guard were additive. It also hardcodes the stale narcotics price 220 (:78, :85, :89); today's price is 576 (`src/data/commodities.js:116`). The live test suite (`test/economy-smuggling-authority.test.mjs`) already uses `ship_drifter` (two M slots, `src/data/ships.js:162`) and pins 576; only the script lags. `station_ceres`, `volPerU 0.6` and `0.20` are still correct — leave them.
- **Build:**
  1. In the script, seed `ship_drifter` instead of `ship_mule` (both sites), and assert both holds actually fitted (fitted count == 2) before the percentage assert.
  2. Read the narcotics price and volume from the live catalog (`COMMODITY_BY_ID` in `src/data/commodities.js`) instead of hardcoding 220; keep every existing fine/exposure assert, with the live price in the expected fine.
  3. Add `notEqual(hiddenCargoPct, 0.40)` (the additive result) alongside the existing `== 0.20` assert, mirroring the test suite.
  4. Mutation-proof, once, by hand: temporarily change the guard's `Math.max` to addition at `src/systems/ships.js:1704`, run the script, confirm it exits non-zero with the assertion, then revert that one hunk exactly. Do not commit `src/systems/ships.js`. No permanent self-test flag (it would need a production hook; simulating addition in-script proves nothing).
  5. Delete the two stray blank lines at `src/ui/customsPrompt.js:9-10` (three blanks at :8-10 today; leave the one normal blank at :8, comment at :11).
- **Files:** `scripts/check-economy-smuggling-authority.mjs`, `src/ui/customsPrompt.js`. (`src/systems/ships.js` is touched only for the temporary mutation proof and reverted uncommitted.) **Lane:** screens/tools

## Risk tier and checks

- **Tier 1.** Checks: `node scripts/check-economy-smuggling-authority.mjs` exits 0 and prints PASS; `node scripts/test-kit/own-tree.mjs --own=scripts/check-economy-smuggling-authority.mjs,src/ui/customsPrompt.js -- node --import ./scripts/test-kit/register.mjs --test test/economy-smuggling-authority.test.mjs` passes; plus the one mutation run in step 4 (non-zero, then reverted). `node --check` on both edited files.

## Done when

- The script seeds `ship_drifter` with a fitted-count==2 assert, prices narcotics from the live catalog, and fails (proven by the mutation run) if the dual-hold guard becomes additive.
- `src/ui/customsPrompt.js` has exactly one blank line before its line-11 comment.
- The mutation hunk in `src/systems/ships.js` is fully reverted (clean `git diff -- src/systems/ships.js` attributable to you).

## Stop rules

- Hard budget: 20 minutes. At budget, commit what is green or revert your own edits and say why in two lines.
- If the script's re-check structure differs from the verified facts above, adapt to the code in front of you and note it in the report; do not edit `test/economy-smuggling-authority.test.mjs` or the data files.
- Never write the word "demo". Keep line endings.
