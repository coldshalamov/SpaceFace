# fh2-look-world-helios-berth-work-lights: Helios berths are lit by real floodlights that land on your hull and the apron

- **Player gets:** Coming in to dock, warm floodlights on the berth masts pour pools onto the apron and your hull, lane beacons pulse green down the approach, and the numbered berth is the brightest place in the harbour.
- **Feel / skill / environment:** Feel: a lawful, watched harbour at golden hour, lit by people who work there. Skill: light and numbers tell a new pilot which berth is theirs and a veteran where the traffic lane runs. Environment: the lights are real sources; a ship crossing them is lit by them.
- **Design call:**
  - Advisor call 2: "Helios's look: painted plate, livery, berth floodlights, lane beacons, stencilled berth numbers." The assets job `fh2-look-bodies-helios-civil-paint` authors the station with `Light_Berth_n` and `Beacon_Lane_n` fixture nodes and the painted numerals; this job makes them light the world.
  - One path per lamp, never three layers: the lamp is ONE pooled light (through `vfxColorLightDirector`, preset row `berth_flood`: colour 0xffc890, peak 3.2, distance 140, director priority 0.5) plus ONE soft elliptical deck splat quad under the mast (multiply-add, one instanced mesh for all berths). The flood cards in `apronFloodlights.js` are deleted for stations that carry berth fixtures; the lamp lens glow is the emissive lens material the assets job puts on the `Light_Berth_n` node (contract below), not a card. `dockApproachBeacons.js` keeps the holo-green lane dashes as signage.
  - Priority rule, specified: the director table gives `berth_flood` priority 0.5; combat and impact cues are 0.8 and above, so when the pool is full a combat cue evicts the lowest-priority, farthest berth light first. Berth lights ramp in over 0.4 s and out over 0.25 s. At most 4 live, nearest to the camera. Steady light, so reduced motion needs nothing special.
  - Node-name contract, checked not assumed: the assets job `fh2-look-bodies-helios-civil-paint` must publish `Light_Berth_n` and `Beacon_Lane_n` nodes in the Helios station GLB. `test/station-berth-lights.test.mjs` reads the GLB node names (via the existing GLB JSON chunk reader used by the asset tests) and fails if absent, so a missing node is a red here, not a silent no-light.
  - `vfx.js` has a single writer: the one bind hunk here lands before the particle jobs (waves 3 and 4) edit it.
- **Build:**
  1. Read `apronFloodlights.js`, `dockApproachBeacons.js`, `vfx/stationNightLights.js` and how the adapter binds them in `vfx.js`; read the node names the assets job publishes in the GLB.
  2. Add a `berth_flood` preset row to `vfxColorLightDirector.js` and request lights from the station fixture nodes in a new `src/render/stationBerthLights.js` (pure decision plus a thin adapter), called where the apron adapter is bound.
  3. Add the deck splat instanced mesh in the same file; delete the card quads for stations with berth fixtures in `apronFloodlights.js`.
  4. Update `test/inf-apron-flood.test.mjs` (cards gone where fixtures exist) and add `test/station-berth-lights.test.mjs`: at most 4 requests, nearest first, none outside stations with fixtures, the GLB nodes exist, combat priority evicts berth lights.
  5. Shoot `helios-apron-t300` and `helios-berth` (from `fh2-look-world-place-stills`); open the PNGs.
- **Files:** `src/render/stationBerthLights.js` (new), `src/render/apronFloodlights.js`, `src/render/vfxColorLightDirector.js`, `src/render/vfx.js` (the one bind call), `test/inf-apron-flood.test.mjs`, `test/station-berth-lights.test.mjs` (new). **Lane:** render
- **Deletes:** The flood cards at stations with berth fixtures.
- **Done means on:** Every Adventure dock approach at stations that carry berth fixtures; Helios first.
- **Check:** Own-tree `node --test test/inf-apron-flood.test.mjs test/station-berth-lights.test.mjs test/inf-dock-approach-beacons.test.mjs`; two stills opened by eye. Presentation only.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-helios-civil-paint, fh2-look-bodies-helios-berth-fixtures-numerals, fh2-content-first-hour-helios-berth-window, fh2-look-world-place-stills
- **Wave:** 2
