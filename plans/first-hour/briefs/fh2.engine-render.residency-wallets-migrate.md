# fh2-engine-render-residency-wallets-migrate: One budget owned by the residency manager

- **Player gets:** Sector arrival prepares under one budget, so two schedulers never fight and hitch.
- **Design call:** Replace the render frame-task lane and the paced/forced budget ledgers ("wallets") with one budget owned by residencyManager.js, migrating every active caller (src/core/frameTaskScheduler.js and its users in renderer, core, HUD, systems). Delete the old lane and wallets. Extend test/residency-one-owner.test.mjs to assert no second budget owner. Split from fh2-engine-render-residency-sector-enter-wallets (step 2).
- **Files:** src/render/residencyManager.js, src/render/renderer.js, src/core/frameTaskScheduler.js, test/residency-one-owner.test.mjs. **Lane:** render
- **Budget:** 90 minutes. **Seat:** terra. **Depends on:** fh2-engine-render-residency-sector-enter-wallets

## Risk tier and checks

Tier 3. Focused tests via own-tree; no boot; read-only terra refutation afterwards.

## Done when

- `git grep` shows one budget owner; the old lane and wallets are gone; residency-one-owner test green.
