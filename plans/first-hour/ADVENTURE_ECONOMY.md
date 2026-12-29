# Muse assignment — Adventure cargo, trade and station services

**Completed assignment.** Use [Adventure World](ADVENTURE_WORLD.md) for current work and [Land Blood](BLOOD_FOUNDATION.md#land-blood) for integration. The original steps below are regression references.

Make earnings, freight and purchases reliable through partial work, failure, dock changes and Continue. This replaces the renderer sprint. Work in the main SpaceFace checkout on local `master`. Keep the [shared queue and handoff rules](BLOOD_FOUNDATION.md#github-checks-and-optional-tuning). Read the latest `.devshots/blood-foundation/{muse,claude}.md` updates. Check current edits before writing.

## Start here

**Fix A2 first.** A helper can handle A1 and B1 together in two test files. Then C1, the rest of A–D and the mixed route in E. If already underway, keep verified work and pick the first open item. One lander commits checked owned paths. Helpers work on disjoint files. Use an authorized independent reviewer for each connected group of changes to behavior or saves. No paid launches.

- Headless Adventure logic only. Leave UI, 3D, audio, input, physics, AI, combat, workers, Swarm, Blood and the combined build alone. If the first incorrect write lies there, send the reproduction to its owner and continue. Keep master runnable alone.
- Each job gives the first experiment, a likely implementation and its stopping condition. A passing existing test that proves all the requested facts closes that case. Only change production when you can demonstrate the fault or remove duplicated work safely. A mismatch in a synthetic setup calls for a real control. Preserve assertions, references, save compatibility and authored gameplay.
- Read one job at a time with `rg -A 5 '^### A2 ' plans/first-hour/ADVENTURE_ECONOMY.md` (substitute ID). Test names below omit `test/` and `.test.mjs`. Start with the first named file or one case. Use the remaining tests when landing related work.

```powershell
node --import ./scripts/test-kit/register.mjs --test --test-concurrency=1 --test-name-pattern="same eight cells" test/first-trade-decant-custody.test.mjs
node --import ./scripts/test-kit/register.mjs --test --test-concurrency=1 test/infer-economy-rows.test.mjs test/ore-carrier-freight-route.test.mjs test/first-hour-economy-floor.test.mjs
```

The first command needs the [A2 test below](#a2-regression). Verify four cases ran. The second originally passed 11/14 locally at `df71ad7f91` and reproduced the three failures in [CI 52326273681](https://github.com/coldshalamov/SpaceFace/actions/runs/52326273681) at `3ab66b481a`. Recheck current sources. Local investigation files are under `.devshots/blood-foundation/ci-52326273681/`. They are disposable, never stage them.

## A. Sealed cargo and mission delivery

### A1 — Fix the split between slots and totals in the test

- In `infer-economy-rows`, import `addCargo` from the existing cargo import. Inside “accepted, delivered, and removed” replace `state.player.cargo.items[CHIPS] += 3` with `assert.equal(addCargo(state, CHIPS, 3), 3)`. The old fixture changes a summary while the four-unit sealed stack still occupies the slots. The failure at line 170 precedes serialization.
- This exact experiment passed all nine cases in a scratch copy. Keep the 4 → 7 → 4 → 2 → reload → 0 checks and refusal of another delivery. Replace the final arithmetic on hardcoded numbers with quantities read from the acquisition, sale, two removals and actual final hold. Leave production slot authority intact.

### A2 — Stock every legitimate installment exactly once

- Add the [regression](#a2-regression) to `first-trade-decant-custody`. Real owners and event bus, seed 4242, Tethys. Single delivery adds 8. Two 4s add only 4. Delivering 2 then 3 then docking adds only 2. All pay 760 once. This uses the mission API directly. It does not establish which player controls expose that API.
- `missions.js` emits `cargo:delivered`. Without `receiptId`, `economy.applyFreightDelivery` reuses the mission key. Give subsequent sealed portions an explicit stable receipt using mission ID and the sealed progress **before** this removal. For example, keep the legacy first key and use `mission-delivery:<id>:from:<prior>` for positive prior progress. Reuse existing saved progress. A retry must carry the identical ID. No random ID, tick, amount-only key or new ledger.
- Cover both `deliverSealedPortion` and the final dock remainder. Review all four emit sites and `_drawSealedUnits` callers. A loss also calls that function. Never turn a loss into a delivery. Preserve full-load receipts used by `economyContracts._onShortageRepairFreight` and `clinicFreightReadout.js`. Keep observer replay and conflicting-quantity rejection. Test a reload after a partial with the legacy first receipt, unequal amounts, identical retries and a changed quantity under one ID. Controls in `m15-shortage-at-the-gate`, `nxi-108-shortage-relief`, `nyx-clinic-freight-readout`.

### A3 — Keep identical goods under different claims separate

- In `infer-economy-rows` start with sealed claims A=4, B=3, plus 2 free from `addCargo`. Sell 2, deliver 1 from A, cancel B. Expect A=3, B=0, held=3, free=0. Reverse acceptance order. For a dropped unit, count it aboard or in the pod exactly once through partial recovery and reload. A missing legacy quantity remains ambiguous.
- Trace `cargoReservations.js` from `preloadedClaim` and `outboardUnits` to `releasableContractUnits`, `markDroppedFreight` and `recoverDroppedFreight`. Resolve discrepancies in the claim owner. Keep a sibling's claim out of cancellation and expiry. Reuse `nxi-109-110-145-157-mission-settlement`, `first-trade-decant-custody`, `mission-dock-cargo-readiness`.

### A4 — Pay once under the agreed terms

- Use the fixture in `nxi-109-110-145-157-mission-settlement`. Compare delivery, abandoned load and short delivery, with and without reload. Record credits before acceptance, after collateral, after settlement and after another dock. Preserve accepted terms after prices move. Verify one close, correct refund or penalty and no duplicate progression credit.
- Separate an open installment from a terminal short delivery. `partialDeliverySettlement` in `src/missions/contractSettlement.js` can close a short job at reduced pay. Keep terminal decisions in `missions.js`. Check `src/world/adventureXp.js` because it listens to each delivery. Distinguish legitimate portions from replaying one receipt. Do not add a second XP or credit writer.

## B. Physical freight and world supply

### B1 — Make the Ceres fixture represent 100 units

- In `ore-carrier-freight-route` import `appendDent, shelfUnitsAt` from `../src/economy/marketModel.js`. In `fixture()` before returning, set `const row = state.economy.markets.station_ceres.cmdty_ore_iron`, `const t = state.simTime || 0`, then `appendDent(row, 'cmdty_ore_iron', t, -60)`. Assert `shelfUnitsAt(row, 'cmdty_ore_iron', t) === 100` before unloading.
- The shelf is equilibrium 160 plus decaying signed adjustments. Raw `stock: 100` alone leaves the live shelf at 160. This setup passed all three scratch cases with the original expected 108 intact. Compare the live shelf too at matched time. On destruction check no positive arrival and preserve any designed loss pressure. No runtime repricing.

### B2 — One economic outcome per lot

- Extend `ore-carrier-freight-route` with unload → repeated unload during the first callback → Continue → late loss. Pair with loss → Continue → late unload. Assert one outcome, same lot ID, exhausted manifest, correct station delta and unchanged player wallet. A real second trip by that hull must still settle.
- Follow `trafficEscortOps._emitArrival`, its pending IDs and `appliedArrivalIds` alongside loss handling in `trafficCausalChainOps.js` and `trafficRecoveryOps.js`. If the opposite outcome slips through, test the existing manifest's remaining custody before publication. Preserve trip-specific identity. Controls in `npc-job-freight-arrival`, `economy-freight-causality` and `freight-cargo-custody`.

### B3 — Explain the seed 4242 iron versus silicate disagreement

- `starter-world-opening-raid-real-path` expected silicate and reported iron. Compare authored seam output, pre-interception working manifest, adopted manifest and reported commodity on one carrier. Identify the first disagreement. Use actual line IDs and quantities, including the documented primary-line choice for mixed holds.
- Preserve the Ironback, provenance, original manifest ID, positive quantity and pre-tally interception. If the contract intentionally follows the working cargo, assert against independently captured **pre-adoption** goods and a second control manifest. Never substitute a new literal solely to pass. Hand raid selection or behavior to Claude.

### B4 — Separate persistent wrecks from fresh salvage

- In `salvage-point-wreck-single` compare the recorded pool before drain, after drain, resident return, far promotion and true demotion. A surviving body retains the drained pool and one sorting pocket. For a fresh body compare with a control created from the same point and generation inputs. Diagnose extra iron at the first creation or merge. Preserve any authored reroll.
- In `charon-salvage-supply` isolate “existing salvor selector”. Check the salvor's slot, job ID and job lookup before selection. Use the test's genuine managed pod and ordinary control. Preserve the two target assertions. A missing assigned job belongs to the job owner unless the fixture omitted real setup. No fallback that accepts an absent job.

## C. Markets and the pilot's wallet

### C1 — Restore the opening iron price without inflating the galaxy

- `first-hour-economy-floor` failed for 6 of 512 seeds. At seed 205 Helios iron has base 14, base equilibrium 364, shelf 32.76, demand 1, rest multiplier 2.29245, market regime 0.770934, average mid 24.36747 and net 23.39160 per unit. Three sell for 70, below `ceil(14 × 3 × 1.75) = 74`. Three cost 77 to buy. Seed 47 sells for 91. Preserve the authored 0.09 equilibrium and normal price curve.
- First experiment in `src/economy/marketModel.js` — bound only the **opening downward regime** for this authored starter listing. A 0.82 lower bound on that factor projects a minimum 74.64 before settlement, changing 7 of 512 initial quotes in the estimate. This is a hypothesis. Verify with real quotes and sales. Apply consistently to both sides, spot and integrated prices, via one shared factor. Respect later regimes, the existing transition blend and imposed events. No time-zero discontinuity, payout patch, seed branches, blanket price floor or changes to commodity data.
- Verify the 512 seeds, buy then sell, split versus bulk, unchanged ordinary prices and later regime transitions. Check an actual three-unit sale with free cargo at seed 205, unrelated Helios fuel, Ceres iron and Tethys. Reuse `economy-closed-form-market` and `trade-settlement-invariants`. If the proposed guard breaks another authored rule, retain the reproducer and isolate the conflict before changing that rule.

### C2 — Settle what was quoted or refuse safely

- Start in `trade-settlement-invariants` and `economy-trade-refusal`. Read `first-trade-decant-custody` for a real command with `expectedTotal`, `requireFullQuantity` and `intentId`. Quote two, let stock or funds drop to one, submit. A full-only request refuses with no mutation. Test a legal partial separately and charge exactly the accepted quantity.
- Compare credits, slots, units, shelf and completed receipts. Same ID and payload once more returns the same result without new effects. Changed side or amount under that ID must conflict. Distinct IDs in one tick must both work. Inspect `economy.execute` before its first write and `_sealTradeIntent` after it. Preserve fractional-volume and safe-integer cases in `economy-credits-safe-integer`.

### C3 — Verify carried cost, including a split sale

- In `economy-trade-receipts` use two units bought at 10, three at 16, then sell three. FIFO cost is 36, unit basis 12, remainder two at 16. Compare a reload between sales and one uninterrupted sequence. Add recovered units last and check the existing base-price fallback for units without a purchased lot.
- Compare the wallet, event, ledger, realized profit and stats. `recordTradeLedger` and `consumeTradeLots` should consume once and pass that result along. Avoid recalculating from the depleted queue. If repeated front removal is demonstrably costly, advance an index and trim the exhausted prefix once. Keep partially consumed head lots.

### C4 — Bound receipts without erasing live obligations

- In `economy-save-history-compaction` and `economy-trade-receipts` check 511, 512, 513 and 1,024 distinct prefixed IDs immediately after writes, after saving and after load. Retry the newest and continue an older still-open mission. Verify receipt order, monotonic next occurrence and fresh trade acceptance.
- `cargoCustody.ensureCommittedIntents` bounds on access. Inspect the journal **directly** before another access can hide an excess entry. If a writer goes over cap, trim after successful insertion through the existing bound logic. Keep recent retries and durable mission facts distinct. Do not add a permanent ID set or scan all history on every quote. Check other writers before claiming a global bound.

## D. Crafting, fuel, repairs and recovery

### D1 — Make an instant build safe at the last free slot

- Extend `crafting-cargo-full-grant` with two controls. Consuming a full input stack frees the last slot. Consuming part leaves it occupied. Include sealed inputs, a ship-store output at capacity and a fitted capacity module beside a loose copy. Record inputs, slots, equipped modules and output before refusal.
- Compare `crafting.js` helpers `cargoCanFitBlueprintSwap`, `fittedSourcePick`, `fittedSourceOverflowText`, `consumeOneModule` and `_grantProduct`. If preview and commitment differ, use the same source choice and post-consumption packing rules before any debit. A reachable refusal costs nothing. Avoid copying the whole player or adding compensating grants.

### D2 — Deliver a finished product once

- In `crafting-queue-release` start a timed job at station A. A second timed job there refuses. B remains available. Fill the hold before completion, advance simulation time past completion, save, restore and free space. Expect one product and one completion across two more updates. In a second arm cancel the blocked job before freeing space.
- Use `normalizeQueues`, `committedProduct` and `crafting.update`. Retain the committed product until grant succeeds. Cancel frees only its own station and intentionally forfeits committed material. Test simulation cases only. Preserve instant work while timed work is busy.

### D3 — Refund only work the yard did not deliver

- Reuse `yard-abort-refund` and `station-services`. Prepay, stop near one third, inspect the actual job, then undock twice. Repeat with a queued job, hull change, sector exit, save mid-pump and a completed repair. For a positive total, expected refund is `round(paid × (total − delivered) / total)`. Example 101 credits, 3 of 10 delivered, 71 refunded. Keep the matching debt-release path separate.
- In `stationServices.js` compare `jobDeliveredUnits`, `_abortJobs`, `_abortForeignHullJobs`, `_applyJobDelta` and `_settleUndelivered`. If two paths pay, remove the settled job from live ownership before notifications. Use actual delivered units after caps. Never refund hardship fuel as cash. Check `station-service-dock-gate`.

### D4 — Protect sealed fuel and debt balances

- `first-trade-decant-custody` has eight sealed cells plus two free. With room, two free cells give 48 fuel. While a pump reserves space, only whole cells fitting the unreserved room may be used. A second request sees the first debit. Recheck after Continue and during departure with `inference26-services-decant-departure`.
- Compare `pendingRefuelUnits`, `decantQuote` and `decantFuelCells`. Share free-quantity and room calculations, rechecking live state at commit. Trace one real note through `_fileDebt`, partial release, reload and payoff with `fb-debt-instrument` and `custody-settles-debt`. A repeated payoff cannot consume another debt or alter credits twice.

## E. Simplify and prove the joined behavior

### E1 — Delete a competing calculation where the evidence supports it

- During A–D collect concrete examples of a second calculation disagreeing with the owner. Prefer one existing owner plus callers. Candidates include free quantity in sale/crafting, price estimation versus commitment, and yard settlement after abort versus completion. Keep policy differences explicit.
- Remove obsolete branches and exercise both callers with the same edge input. Preserve refusal reasons and event order. Skip consolidation if no duplicate survives. Avoid a generic transaction framework, new journal, global cache or unrelated file split.

### E2 — One mixed route through real save and load

- Extend the tiny `boot(tc)` in `first-trade-decant-custody` (missions, economy, station services, save). Keep its isolated store and cleanup. Accept eight cells, buy two, sell one free unit, turn in two sealed units at Tethys through the mission API. Run uninterrupted and two independent restore arms at the same checkpoint. Reacquire state and rows after load. The fixture's `reload()` returns to Helios. Restore the intended destination explicitly before final docking.
- Finish the other six by docking. Expect one completion, stock +8 at the destination and one free cell. Book a real available service, leave and save again. Compare wallet as starting credits minus purchases plus sale and reward minus net service cost, actual slots, mission progress, matching-time shelves and reward counts. If the berth lacks that service use the real yard fixture. Keep a pre-change file when a format changes. No browser needed.

### E3 — Remove a measured source of work

- Use the mixed route to count inspected rows, claim scans, queue shifts or repeated materialization with 1 and 100 unrelated listings. Good first candidate is `beginCargoClaims()` reused within **one read-only pass** of several commodities. It caches outboard units. Discard at any change in holds, claims or pods. Verify identical outputs, event order and RNG state. Keep a win demonstrated by reduced work. Avoid timing-driven churn.
- Compare stable record counts and bytes before and after matched round trips. `save-growth-dock-trade-flat` passed 52 cycles locally in 1,107 s but hit GitHub's 180 s file timeout. Do not rerun it per change or via the same short limit. If persistence changed materially, use the full existing soak once under the shared game lock on a quiet machine. Keep its tail window and assertions. Report missing evidence honestly.

## Landing and finish

- Commit checked owned paths in coherent batches. Reuse exact-SHA runs on `foundation/integration`. For missing coverage on published changes, `gh workflow run all-tests.yml --ref foundation/integration -f "tests=$paths"` takes space-separated paths. Check which SHA ran. Reuse failures by case and cause. Keep working during CI or review. No full local suite, direct push, baseline or CI policy change, Play or release.
- In `.devshots/blood-foundation/muse.md` give completed IDs, tested SHA, checks, outstanding issue and owner per batch. Share new save/event tests with Claude immediately. Claude owns combined verification. Finish independent work without waiting. Account for all 19 IDs as fixed and verified, already proved, or open with a reproducer and next owner. Record actual code removed and untested cases.

## A2 regression

Add this block to `test/first-trade-decant-custody.test.mjs`, moving the import beside the others. A scratch run of this block against the existing fixture passed the control and failed the other three. Test a receipt retry through the economy handler. Re-emitting an entire delivery would also invoke unrelated gameplay listeners.

```js
import { shelfUnitsAt } from '../src/economy/marketModel.js';

for (const parts of [[], [4], [4, 4], [2, 3]]) {
  test('same eight cells reach the shelf via ' + (parts.join('+') || 'dock'), () => {
    const t = boot();
    try {
      const m = t.accept(), dest = m.destStationId;
      const econ = t.sim.registry.get('economy');
      econ.ensureMarket(dest);
      const shelf = () => shelfUnitsAt(t.state.economy.markets[dest][CELL], CELL, t.state.simTime);
      const before = shelf(), delivered = [];
      t.bus.on('cargo:delivered', p => delivered.push({ ...p }));
      t.state.world.currentSectorId = FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;
      t.state.ui.dockedStationId = dest;
      for (const n of parts) assert.equal(t.m.deliverSealedPortion(m.id, n).removed, n);
      t.deliver();
      assert.equal(t.completed.length, 1);
      assert.equal(t.state.player.credits, 20760);
      assert.equal(t.state.player.cargo.items[CELL] ?? 0, 0);
      assert.equal(delivered.reduce((sum, p) => sum + p.qty, 0), 8);
      assert.equal(shelf() - before, 8);
      for (const p of delivered) assert.equal(econ.applyFreightDelivery(p).duplicate, true);
      assert.equal(shelf() - before, 8);
    } finally { t.close(); }
  });
}
```
