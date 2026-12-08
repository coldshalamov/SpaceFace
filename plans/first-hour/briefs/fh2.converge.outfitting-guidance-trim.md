# fh2-converge-outfitting-guidance-trim: Shipworks read-outs no screen shows are deleted

- **Player gets:** Nothing changes on screen; Shipworks stays as it is. Hidden outfitting guidance stops being read by every agent and shipped to every player.
- **Feel / skill / environment:** n/a (backend). Keep list: nothing visible is removed.
- **Design call:** Advisor call 3: "Shipworks read-outs (#27): DELETE, keeping stopDistanceEstimate." At HEAD the handling band, mass delta and engineering preview modules are already gone (`src/ui` and `src/data` hold no `shipBandModels`, `massDelta` or `engineeringPreview`; confirm with Glob and say so). What remains is `src/ui/station/outfittingGuidance.js` (`:219-515` was the dead range): delete every export that `src/ui/station/screens/shipworks.js` and the hull-switch guidance do not import; keep whatever `stopDistanceEstimate` lives in, moved to a small module if its file dies.
- **Build:** 1. Grep every export of `outfittingGuidance.js` against its importers. 2. Delete the unreferenced exports and their tests (`lg-*`, `inf-081`, `nxb-030`, `nxb-056` if they pin only deleted code). 3. If a deleted export is named in `src/localization/catalogs/en-US.generated.js` or `src/ui/gameGraphModules.js`, regenerate them with their generators (never by hand).
- **Files:** `src/ui/station/outfittingGuidance.js`, `src/ui/station/screens/shipworks.js` (read), `test/shipworks-hull-switch-guidance.test.mjs`, the generated catalogs only if a name changes. **Lane:** screens
- **Deletes:** The unreferenced outfitting-guidance exports and their pins.
- **Done means on:** Shipworks opens and behaves exactly as before.
- **Check:** `node scripts/ui-bench.mjs --shot=<shipworks id>` before and after (open both PNGs); node --test test/shipworks-hull-switch-guidance.test.mjs test/shipworks-fit-from-hold.test.mjs.
- **Budget:** 35 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 2
