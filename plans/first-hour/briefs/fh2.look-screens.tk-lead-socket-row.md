# fh2-look-screens-tk-lead-socket-row: Telekinesis has its own lead entry on the power bar, filling as it becomes ready

- **Player gets:** The main power sits first on the power bar with a fill that rises as it recharges and the right key beside it (RMB on keyboard, LB + X on pad, the touch key on phones).
- **Feel / skill / environment:** Feel: the main power reads as the main power. Skill: readiness is learnable at a glance. Environment: none.
- **Design call:** Advisor call 3, UI rulings 3 and 8: a lead socket on the power row, readiness as its fill (R17 "state lives on the power's tile", never a floating chip), showing the LB+X chord glyph; the chord stays. Slot 0 is Travel and stays (the rail model, `VERB_TO_SLOT`, `RAIL_SLOTS`, `SLOT_ARSENAL` and the swarm filter are indexed by it): Telekinesis is a separate lead entry, index 9 in the model, rendered first by the rail's order list, nothing renumbered. Its fill reads `state.player.telekinesis.readyAt` (the field `systems/telekinesis.js` writes and `systems/input.js` gates on): fill = 1 - clamp((readyAt - simTime) / `telekinesisRechargeFor(state, level)` from `src/data/telekinesis.js`), and 1 when `readyAt` is missing or past. No new sim state. Key text: `powerKeyLabel(state, "telekinesis")` already gives it; the pad string comes from the existing `padSlotGlyph` path in `hudAdapter.js` with `LB+X` added to its table; phones use the existing touch-key output. No second device register (`fh2-look-screens-glyphs-follow-device` later folds the table into `controlPrompts.js`). `POWER_STRIP.telekinesis` already carries `icon: target`. This job is the row and the fill; the larger frame is the next job.
- **Build:**
1. In `hudAdapter.js` add the telekinesis entry (index 9) with `ready` from the formula and `RAIL_STATE` ready/cooling from it.
2. Add `LB+X` for action `telekinesis` to the pad table `padSlotGlyph` reads.
3. In `powerRail.js` render the entry first, using the other slots' tile markup and a fill bar bound to `ready`; the phone markup shows the touch key and carries `data-rail-lead="1"`.
4. Add bench id `power-rail-tk` (ready, half, cooling; desktop and `--phone`) to `scripts/lib/uiBenchCatalog.mjs`.
5. Tests: ready, half, cooling, pad glyph, phone key.
- **Files:** `src/ui/orrery/hudAdapter.js`, `src/ui/powerRail.js`, `scripts/lib/uiBenchCatalog.mjs`, `test/tk-lead-socket.test.mjs`. **Lane:** screens
- **Deletes:** Nothing; it fills the missing seat.
- **Done means on:** Every flight with the power bar: Telekinesis is the first tile.
- **Check:** `node --test test/tk-lead-socket.test.mjs test/power-rail.test.mjs test/orrery-hud-adapter.test.mjs`; `node scripts/ui-bench.mjs --shot=power-rail,power-rail-tk --walk` desktop and `--phone`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-hud-delete-gyre-cloak-slots
- **Wave:** 1
