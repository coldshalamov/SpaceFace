# fh2-look-screens-station-strips-civil: Hub strips are painted plate at civil and institutional ports

- **Player gets:** At Helios and other civil or institutional stations the strips under the painting read as ivory painted plate with a livery band, not dark glass.
- **Feel / skill / environment:** Feel: a port that looks cared for. Skill: you read who runs a place before you act. Environment: Helios keeps its own look.
- **Design call:** Advisor call 3, UI ruling 7: restyle the strips in each station's own material; dossier weak item 6: dark glass strips are nearest the banned dark-mode dashboard. Consumes the export `stationOwnerClass(stationId)` that `fh2-look-bodies-station-owner-material-split` adds beside its `STATION_SURFACE_CLASS` table in `src/data/palettes.js` (values `civil`, `institutional`, `yard`; outlaw stations resolve to `yard`); this job never defines the table. `civil` and `institutional` take this branch (institutional uses the civil plate with the faction colour on the band). Colours come from the deckplate/Foundry tokens already in `src/ui/deckplate/tokens.js` (plate = the light ink token, rule = the dark ink token), no new hex values. `data-station-owner` on the station root. The hub uses no `backdrop-filter`, so there is no step for it.
- **Build:**
1. Set `data-station-owner` in `stationScreen.js` from `stationOwnerClass`.
2. Restyle the `.sx-*` strip classes in `stationStandard.js` for `[data-station-owner="civil"],[data-station-owner="institutional"]`: plate fill, 1 px ink rule, 6 px livery band on the top edge, ink text; delete the dark-glass rules these replace.
3. Shoot Helios for `station-hub,station-market,station-contracts`, judge against Helios's own identity, open the PNGs.
- **Files:** `src/ui/station/stationScreen.js`, `src/ui/orrery/stationStandard.js`, `src/ui/station/stationStyles.js`. **Lane:** screens
- **Deletes:** The dark-glass strip look for civil and institutional ports.
- **Done means on:** Every dock at a civil or institutional station, first dock included.
- **Check:** `node scripts/ui-bench.mjs --shot=station-hub,station-market,station-contracts --walk`.
- **Budget:** 55 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-station-one-hull-read, fh2-look-bodies-station-owner-material-split
- **Wave:** 2
