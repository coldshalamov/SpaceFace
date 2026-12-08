# fh2-look-screens-sizes-station-first-dock: The first dock reads cleanly at every show size

- **Player gets:** The Helios hub, Jobs, Market, Shipworks and Bar fit with no clipped word at every size.
- **Feel / skill / environment:** Feel: a port that looks cared for. Skill: none. Environment: Helios keeps its own identity wording.
- **Design call:** Same family rule on the first-dock ids. Runs after the hull-read, strips and first-buy jobs, which have already edited `concourse.js`, `stationStandard.js` and `shipworks.js`. Run the shoot command once and number the printed findings. Fix at most the first eight by severity (overlap, clipped text, offscreen control, then everything else), in the owning module; list the rest in the report as numbered lines. Do not edit `scripts/lib/uiBenchCatalog.mjs`; a finding the catalogue itself causes is reported, not fixed. 
- **Build:**
1. Shoot `station-hub-first-dock,station-contracts-first-dock,station-hub,station-market,station-shipworks,station-bar` at the four sizes.
2. Fix the capped findings; `--walk` each.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
- **Files:** `src/ui/station/screens/concourse.js`, `src/ui/station/screens/contracts.js`, `src/ui/station/screens/bar.js`, `src/ui/station/screens/market.js`, `src/ui/station/screens/shipworks.js`, `src/ui/orrery/stationStandard.js`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** First dock.
- **Check:** The shoot command above, first eight findings cleared.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-station-strips-yard, fh2-look-screens-first-buy-recommended
- **Wave:** 3
