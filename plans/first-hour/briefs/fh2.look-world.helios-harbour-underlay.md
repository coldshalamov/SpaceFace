# fh2-look-world-helios-harbour-underlay: Helios has a working harbour beneath the play plane: gantries, berth decks and moving lights

- **Player gets:** Looking past your ship you see the harbour has depth: gantry spans, berth decks and tug lights far below the play plane that slide at their own parallax. Helios feels like a busy, watched port, not a station floating in a void.
- **Feel / skill / environment:** Feel: a working harbour seen at a distance (R16: the opening is a working harbour). Skill: traffic lights below show where the lanes run. Environment: scenery under the fight at 40 to 120 WU depth, never in the way of the play plane.
- **Design call:**
  - `og.surfaces-under-the-fight`: scenery 40 to 120 WU below the play plane. Reuse authored parts: `place_maintenance_gantry.glb`, `place_shuttle_dock.glb`, `place_dock_interior.glb` (no new models). Painted civil colours match `fh2-look-bodies-helios-civil-paint`.
  - Placement: a deterministic ring of 24 instances (InstancedMesh, one draw per part) from `hash32(sectorId, i)` at radius 900 to 2400 around the station, y between -40 and -120, slowly rotating gantry arms (0.01 rad/s). 10 tiny moving tug lights (additive points on one Points mesh) travel along 3 closed loops at 6 to 14 WU/s.
  - Lit by the sector sky light (`fh2-look-world-place-light-rig-from-sky`); fogged toward the background colour by depth; never casts or receives shadow; excluded from collision and from the presented body table (render-only dressing, `rc.dressing-placement` path).
  - Scale per part (the GLBs are building-sized, so the instances are scaled to read as harbour structure at depth): gantry 0.35, shuttle dock 0.25, dock interior 0.2 of authored size; each instance fades to the background colour linearly between 1,400 and 2,400 WU camera distance. Instances use one instance matrix each (no per-instance material).
  - Honest limit: this is depth dressing, a ring of gantries and decks under the plane; it supports the harbour read with the berth lights and the planet, it does not carry it alone. Therefore wave 4, behind the jobs that carry the player.
  - Reuse path: the placement is a data row per sector (`HARBOUR_UNDERLAY_BY_SECTOR[sectorId] = { parts, count, radius, y }`), Helios only filled in this job; a second sector adds a row, not code.
  - Cost: 3 draws plus 1 points draw, gated by a draw-count test over the real mounted sector scene (`fh2-look-world-frame-cost-ledger`); no per-frame allocation.
- **Build:**
  1. New `src/render/harbourUnderlay.js`: placement, instancing, the tug loops, update(dt).
  2. Mount it where sector scenario props are mounted (read `scenarioProps47a.js`; `sectorLandmarkBackground.js` is a recipe wrapper, so mount there only if it exposes a dressing hook, otherwise from the scenario-props mount), driven by the data row.
  3. Add `test/harbour-underlay.test.mjs`: deterministic placement per sector id, y range, instance counts, draw count at most 4 on the real mounted scene, the data row table has Helios only.
  4. Shoot `adv-helios-station-t500`; open it; depth visible beyond the station.
- **Files:** `src/render/harbourUnderlay.js` (new), `src/render/sectorLandmarkBackground.js` (mount hunk), `test/harbour-underlay.test.mjs` (new). Read only: `src/render/scenarioProps47a.js`. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Every visit to Helios.
- **Check:** Own-tree `node --test test/harbour-underlay.test.mjs`; one still opened by eye. Presentation only.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-frame-cost-ledger, fh2-look-world-place-light-rig-from-sky, fh2-look-world-helios-berth-work-lights
- **Wave:** 4
