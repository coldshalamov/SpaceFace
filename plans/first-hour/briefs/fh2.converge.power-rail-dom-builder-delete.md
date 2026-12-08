# fh2-converge-power-rail-dom-builder-delete: The power rail has one builder

- **Player gets:** Nothing changes: the live power rail (the row with the telekinesis lead socket) stays. The old DOM builder that no longer draws it goes.
- **Feel / skill / environment:** n/a (backend); one system, not two. The row is where telekinesis readiness and the LB+X glyph live (advisor call 3 ruling 3).
- **Design call:** Converge packet D-U2. `powerRail.js:320-363` and `:749-942` (the DOM builder only; the earlier note that `:321-834` is dead was wrong, it breaks the live flight cluster), the `.sf-prail` selectors (`hud.js:6122`, `:6308`), the `sf-pslot-sweep` keyframes, `SWEEP_R` constants if unread, the matching power-rail test cases. Re-grep first: `fh2-content-first-hour-one-teaching-ledger` also edits `powerRail`; run after it.
- **Build:** 1. Grep every importer of each function in the ranges; delete only what has none. 2. Delete selectors, keyframes and constants. 3. Rewrite power-rail tests to the live model.
- **Files:** `src/ui/powerRail.js`, `src/ui/hud.js`, `test/power-rail.test.mjs`, `test/worker-power-rail-view.test.mjs`, `test/inst-02-comms-fan-power-rail.test.mjs`. **Lane:** screens
- **Deletes:** The dead DOM builder, its CSS and its test cases (~240 lines).
- **Done means on:** The flight HUD power row looks and behaves exactly as before.
- **Check:** `node scripts/ui-bench.mjs --shot=<flight hud id>` before and after, open both PNGs; node --test on the power-rail tests.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-one-teaching-ledger
- **Wave:** 2
