# fh2-converge-station-signs-and-small-ui-exports-delete: Hidden bay signs and three dead UI exports leave

- **Player gets:** Nothing changes on desktop. If the phone station screen still shows the bulletin signs, they stay and this job only deletes the exports.
- **Feel / skill / environment:** n/a (backend).
- **Design call:** Converge packets D-U4 and D-U8. First `ui-bench --phone` a docked station: if `mobileScreenLayouts.js:313` shows the signs, KEEP `.sxb-signs` (product call) and do only the exports. Otherwise delete the `.sxb-signs` block in the station frames sheet (locate with `Grep sxb-signs`) `.sxb-signs`, the `src/ui/station/adBoard.js:362-370` writes (keep `selectStationSign`) and the CSS rules. Exports: `src/ui/station/screens/market.js:990-995 quoteAgeWord`, `src/ui/orrery/hudAdapter.js:174-183 padSlotGlyph`, and the `hudAdapter.js:276-278` `unlockedPowers` reader (no writer; moved here from the dead-input-rope job so one screens writer owns this file) (`swarmQuickStart` is already gone) (callers move to `bindings.js gamepadGlyphForAction`).
- **Build:** 1. Phone shot. 2. Grep importers; delete. 3. node --check.
- **Files:** `src/ui/station/adBoard.js`, `src/ui/station/screens/market.js`, `src/ui/orrery/hudAdapter.js`, `src/ui/bindings.js`, and the one file `Grep sxb-signs` names. **Lane:** screens
- **Deletes:** ~110 lines of dead UI.
- **Done means on:** Docked stations and the HUD look as before.
- **Check:** `ui-bench --shot` of a docked station (desktop and `--phone`); node --check.
- **Budget:** 30 minutes. **Seat:** deepseek
- **Depends on:** fh2-converge-dead-ui-modules-delete
- **Wave:** 3
