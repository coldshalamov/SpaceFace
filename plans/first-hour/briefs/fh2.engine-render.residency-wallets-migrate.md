# fh2-engine-render-residency-wallets-migrate: One budget owned by the residency manager

- **Player gets:** Sector arrival prepares under one budget, so two schedulers never fight and hitch.
- **Design call:** Replace the render frame-task lane and the paced/forced budget ledgers ("wallets") with one budget owned by residencyManager.js, migrating every active caller (src/core/frameTaskScheduler.js and its users in renderer, core, HUD, systems). Delete the old lane and wallets. Extend test/residency-one-owner.test.mjs to assert no second budget owner. Split from fh2-engine-render-residency-sector-enter-wallets (step 2).
- **Files:** src/render/residencyManager.js, src/render/renderer.js, src/core/frameTaskScheduler.js, test/residency-one-owner.test.mjs. **Lane:** render
- **Budget:** 90 minutes. **Seat:** terra. **Depends on:** fh2-engine-render-residency-sector-enter-wallets

## Risk tier and checks

Tier 3. Focused tests via own-tree; no boot; read-only terra refutation afterwards.

## Done when

- `git grep` shows one budget owner; the old lane and wallets are gone; residency-one-owner test green.

## Changed approach (12-11 02:00)

Terra stopped (5 min, no code) on a real conflict: residencyManager.js imports Three.js, but the budget is also consumed by sim-side core (eventBus.js, sectorEnterDefer.js, titleDwellRunner.js via pacedSlice.js). Design call: the one budget owner is the PURE core module src/core/pacedSlice.js (no Three.js, no DOM). Fold the frame-task lane (src/core/frameTaskScheduler.js) and the paced/forced ledgers (render/decodeTaskBudget.js) into it, migrate every caller (hud.js, eventBus.js, sectorEnterDefer.js, titleDwellRunner.js, the render consumers), delete frameTaskScheduler.js and decodeTaskBudget.js, and make residencyManager.js a consumer of that one budget (not a second owner). Extend test/residency-one-owner.test.mjs to assert exactly one budget owner exists. Files widened to: src/core/pacedSlice.js, src/core/frameTaskScheduler.js, src/core/eventBus.js, src/core/sectorEnterDefer.js, src/core/titleDwellRunner.js, src/ui/hud.js, src/render/decodeTaskBudget.js and its render callers, src/render/residencyManager.js, src/render/renderer.js, test/residency-one-owner.test.mjs. Tier 3 now: sim-side callers; own-tree check:sim:quick twice, same hash.
