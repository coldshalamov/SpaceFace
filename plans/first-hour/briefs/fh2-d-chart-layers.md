# fh2-d-chart-layers: Stations, hazards, rock fields, wrecks and traffic appear on the chart at the zoom where they matter, with a legend

- **Player gets:** Stations show their shape and name as you zoom in, hazards read as hazards, hostile and friendly contacts are told apart, and a legend names every mark.
- **Design call:** A layer is one function, (model band, camera) to marks, registered in a table. Built-in layers: terrain, rock fields, stations, hazards, wrecks and pickups, traffic, contacts. Contacts keep the existing ALLY and HOSTILE glyph rules and the contact visibility rules in contactVisibility.js; rockFieldRegion.js and tacticalMapGrammar.js are folded in as layer helpers. The legend is generated from the registered layers, so a mark with no legend row cannot exist. Every mark is also a focusable target (used by the input job).
- **Build:**
  1. chartLayers.js: layer table and the seven built-in layers.
  2. chartLegend.js: legend from the table.
  3. Test through the live model: each layer draws at its band and not outside it.
- **Files:** src/ui/chart/chartLayers.js, src/ui/chart/chartLegend.js, src/ui/map/contactVisibility.js, src/ui/map/rockFieldRegion.js, src/ui/map/tacticalMapGrammar.js, test/chart-layers.test.mjs. **Lane:** screens.
- **Deletes:** Nothing yet; old layer files are deleted by the port and delete jobs.
- **Done-when:** The chart shows all seven layers on the ordinary route. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-layers.test.mjs; node scripts/ui-bench.mjs --shot=chart-sector --walk.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-chart-renderer
