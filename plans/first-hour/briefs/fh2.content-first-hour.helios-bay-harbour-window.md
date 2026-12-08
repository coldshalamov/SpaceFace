# fh2-content-first-hour-helios-bay-harbour-window: Helios's berth window looks out on its harbour painting, lit warm

- **Player gets:** The Helios berth window shows the harbour you know from the painting, with the docked hull lit by the bay lamps, not a dark box.
- **Feel / skill / environment:** Feel: warm arrival at the safest harbour in the system. Skill: none. Environment: Helios is the zero-hostile harbour and must read as home.
- **Design call:** The live berth scene is `SCENES.berth` in `uiStage.js` (sky, fog, floor, lights spec). Give it a per-station override: for `station_helios` the sky layer is the existing painted sky from `resolveBackgroundPaintedSky(SECTOR_VISUAL_PROFILES.helios_core)` (the same plate the old exclusion stood on), the fill light is warm (3200 K, intensity 1.3x the default berth key), fog density halved so the far bay structure reads, and the docked hull sits at the existing berth mark. Defects this fixes, named from the commit that caused the exclusion: the dark interior read and the flat grey backdrop. No new art: the painting exists. Other stations keep their spec exactly. This is render work (a scene spec), not asset work, because no file is authored.
- **Build:**
  1. Add the optional per-station `skyPlate`, `keyColor`, `fogScale` fields to the berth spec and read them in `buildStage` for the berth only.
  2. Fill them for `station_helios` from the painted sky resolver.
  3. Still: `node scripts/ui-bench.mjs --shot=station-hub` at 1536x864 and 1280x720, open the PNG, and tune the three numbers once.
- **Files:** `src/render/uiStage.js`, `test/ui-stage-berth-spec.test.mjs`. **Lane:** render
- **Deletes:** the `painted-berth` Helios special case in the prewarm path if the still shows the live window now carries Helios.
- **Done means on:** Docking at Helios.
- **Check:** `node scripts/ui-bench.mjs --shot=station-hub`, open the PNG; `node --test test/ui-stage-berth-spec.test.mjs test/station-berth-stage.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-helios-berth-window
- **Wave:** 2
