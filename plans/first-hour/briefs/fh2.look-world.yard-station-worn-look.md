# fh2-look-world-yard-station-worn-look: Yards and outlaw stations are lit like the Foundry: sodium work lamps, oily floor, soot

- **Player gets:** The first Hitch ticket sends you into a yard, and the yard looks like a place that works hard: orange sodium lamps on masts pool light on the apron and your hull, with soot and scrape marks on the plate, in the same worn language as the Foundry.
- **Feel / skill / environment:** Feel: a rough working place after the clean civil harbour. Skill: lamp pools mark the berths and the traffic lane. Environment: the lamps are real lights; a hull crossing a pool is lit by it.
- **Design call:**
  - Advisor call 2 splits stations by owner: civil gets clean paint (done by `fh2-look-bodies-helios-civil-paint`), yards and outlaws get the worn Foundry look. The material half is `fh2-look-bodies-station-owner-material-split`; this job is the light and floor half.
  - One system, not a second one: reuse the berth light path built by `fh2-look-world-helios-berth-work-lights` (`stationBerthLights.js`). Add one preset row `yard_sodium` in `vfxColorLightDirector.js` (colour 0xff9a3c, peak 2.6, distance 120, priority 0.5, same 4-live cap and ramps) selected by the station's owner class (`yard`, `outlaw`) instead of `berth_flood`; the same deck splat mesh, tinted orange.
  - Floor: yard aprons receive scorch and scrape marks at mount through the existing `floorMarks.js` ring (`ring.add(FLOOR_MARK_KIND.scorch | scrape, ...)`, deterministic from `hash32(stationId, i)`): 10 scorch marks of 6 to 14 WU and 6 scrape runs near the berths, once at mount, never a second decal system.
  - Look mood stays the sector's existing `sodium_yard` rig (Sker, Dione, Eunomia); nothing in `lookMoods.js` changes.
- **Build:**
  1. Add the `yard_sodium` preset and the owner-class selection in `stationBerthLights.js` and `vfxColorLightDirector.js`.
  2. Add `stationApronWear(stationId, ownerClass)` that stamps the deterministic marks through the floor-mark ring at mount (a small function in `stationBerthLights.js`; floorMarks gets no change).
  3. `test/station-berth-lights.test.mjs`: owner class selects the preset; marks deterministic and counted; civil stations get none.
  4. Shoot `yard-station` (stage from `fh2-look-world-place-stills`); open it.
- **Files:** `src/render/stationBerthLights.js`, `src/render/vfxColorLightDirector.js`, `test/station-berth-lights.test.mjs`. Read only: `src/render/floorMarks.js`. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Every visit to a yard or outlaw station in Adventure, including the first Hitch ticket's yard.
- **Check:** Own-tree `node --test test/station-berth-lights.test.mjs`; one still opened by eye.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-helios-berth-work-lights, fh2-look-bodies-station-owner-material-split, fh2-look-world-place-stills
- **Wave:** 3
