# fh2-engine-render-residency-sector-enter-wallets: Sector-enter materializer and the paced/forced wallets live in the residency owner

- **Player gets:** Entering Helios or any sector prepares through one owner with one budget, so arrival never hitches from two competing schedulers.
- **Design call:** Residency-fold and -fold-rest moved every admission module into residencyManager.js. Remaining: (1) move the sector-enter materializer out of renderer.js into residencyManager.js; (2) replace the render frame-task lane and the paced/forced budget ledgers ("wallets") with one budget owned by the residency manager, migrating every active caller in renderer, core, HUD and other systems (src/core/frameTaskScheduler.js and its users), preserving scheduling behaviour; delete the old lane and wallets; (3) extend test/residency-one-owner.test.mjs to assert no second admission/budget owner exists.
- **Files:** src/render/residencyManager.js, src/render/renderer.js, src/core/frameTaskScheduler.js, test/residency-one-owner.test.mjs. **Lane:** render
- **Deletes:** the frame-task lane and paced/forced wallets.
- **Budget:** 90 minutes. **Seat:** terra
- **Depends on:** fh2-engine-render-residency-fold-rest
- **Wave:** 2 (performance stage 4)

## Risk tier and checks

Tier 3. Focused tests via own-tree; no boot; read-only terra refutation afterwards.

## Done when

- git grep finds one budget owner; the sector-enter materializer is not in renderer.js.

## Changed approach (12-11 01:00)

Terra stopped in 4.6 min with no code: the packet read as one big migration. Do it in slices and land each: SLICE 1 only in this run = step (1), move the sector-enter materializer out of renderer.js into residencyManager.js (renderer.js calls the manager; the old closure is deleted) plus the one-owner test assertion for it. A slice-1 landing is a valid PARTIAL; the wallets/frame-task lane (step 2) becomes follow-up job fh2-engine-render-residency-wallets-migrate. Note: src/render/residencyManager.js is LF in the working tree and CRLF at HEAD; ignore the whole-file diff, use `git diff -w` to see real hunks, and keep line endings as the working tree has them.
