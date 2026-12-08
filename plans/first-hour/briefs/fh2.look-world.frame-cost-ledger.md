# fh2-look-world-frame-cost-ledger: One test fails when the look jobs together add too many draws, lights or passes

- **Player gets:** No visible change: the first hour stays smooth because the combined cost of the new lights, shafts, decals and dressing is checked every time anyone lands.
- **Feel / skill / environment:** Feel: steady frame rate in a lit, detailed place. Skill: none. Environment: none.
- **Design call:**
  - Six look jobs add draws, lights or passes (berth lights, harbour underlay, shafts, splats, scorch marks, yard lights). One table, one test, so the lead is not the first to find out on the T4.
  - `src/render/lookCostLedger.js` exports `LOOK_COST_BUDGET` = per scene: Foundry hall mounted and Helios station sector mounted, each with `maxDrawCalls`, `maxPooledLights` (the director's cap), `maxPostPasses`, `maxExtraInstancedMeshes`. Numbers are set from the real scene at the time of writing plus the declared additions: Foundry plus 3 draws (splat skirt/band merged, scorch uses the existing ring) and 1 pass (shafts); Helios plus 4 draws (underlay) and 4 pooled lights (berth).
  - The test builds the scenes headless with the same mock renderer used by `test/foundry-render-set.test.mjs` and counts draw calls, lights and passes; it fails above the budget with the sum of declared look additions in the message. A budget only changes in the commit that adds the cost.
- **Build:**
  1. Add the ledger module and `test/look-cost-ledger.test.mjs`.
  2. Count through the existing scene walk helper in `test/foundry-render-set.test.mjs` (extract it into `test/helpers/` if needed).
- **Files:** `src/render/lookCostLedger.js` (new), `test/look-cost-ledger.test.mjs` (new), `test/foundry-render-set.test.mjs` (helper extraction only). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Runs with every test pass; a landing that breaks the budget goes red.
- **Check:** Own-tree `node --test test/look-cost-ledger.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-foundry-light-splat-sources
- **Wave:** 2
