# fh2-d-chart-data: The chart reads the real world: terrain, rock fields, stations, hazards and traffic as one zoomable data layer

- **Player gets:** Nothing new on screen yet; every later chart job reads one snapshot of the real place instead of per-map copies.
- **Design call:** One read-only model, built from the same sector, rock-field, station, hazard and traffic data the sim steps, taken from the published worker snapshot (never a second query into the sim). It stores features in a spatial tile index with a level of detail per zoom band: system bands carry sector shapes, lanes, stations and faction fronts; mid bands add rock-field outlines and hazard zones; local bands carry individual rocks, wrecks, pickups and live traffic. Today's src/ui/navigation/localSpaceMapModel.js is the seed and is folded in, not kept beside it. One model, one clock: it reads the frame-published pose, never wall time.
- **Build:**
  1. Create chartWorldModel.js: snapshot in, tile index and feature lists per LOD band out, incremental refresh (only changed tiles).
  2. Fold localSpaceMapModel.js into it and move its callers to the new module.
  3. Test through the live producer: build a model from a real sector state and assert features exist at every band and that a rock inside the ship's sector appears at local zoom only.
- **Files:** src/ui/chart/chartWorldModel.js, src/ui/chart/chartLod.js, src/ui/navigation/localSpaceMapModel.js, test/chart-world-model.test.mjs. **Lane:** screens.
- **Deletes:** src/ui/navigation/localSpaceMapModel.js once its callers are moved.
- **Done-when:** Every consumer of localSpaceMapModel reads the new model on the ordinary route. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-world-model.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
