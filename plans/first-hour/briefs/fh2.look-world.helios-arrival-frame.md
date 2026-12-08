# fh2-look-world-helios-arrival-frame: Arriving at Helios is one composed frame: the planet, the lit station and the harbour together

- **Player gets:** The first Adventure minute opens on a framed arrival: the big ringed planet behind, the station lit by the same sun, berth lights coming on and harbour traffic moving, all in one view, then the ship is yours.
- **Feel / skill / environment:** Feel: you have arrived somewhere. Skill: the lit side of the station tells you the sun direction and where the berth is. Environment: planet, station and traffic share one light.
- **Design call:**
  - The planet, light rig and berth lights each land separately; this job composes the arrival and adds only the glue. On the arrival ordinary route (the first Helios sector load of an Adventure run) the camera holds a framing the stills define: planet centre at 0.62 of screen width, station at 0.35, ship near the berth lane, for 4 s using the existing camera request queue (`fh2-feel-frame-10-camera-request-queue`, a `framing` request at lowest priority that any input cancels at once).
  - Berth lights ramp in staggered by 0.5 s per light as the arrival frame holds, using the same `berth_flood` ramp (no new light path).
  - No scripted cinematic: input cancels, the frame is just where the camera starts.
- **Build:**
  1. Add `heliosArrivalFraming()` to the sector arrival hook (named in `fh2-content-first-hour-helios-berth-window`), pushing one framing request.
  2. Stagger the berth light ramp offsets in `stationBerthLights.js` when the arrival flag (set by that hook for 6 s) is on.
  3. `test/helios-arrival-frame.test.mjs` (new): request pushed once on first Helios load of a run, none on later loads, input cancels, stagger offsets 0.5 s.
  4. Shoot `helios-apron-t300` and `adv-helios-station-t500`; open both and judge the combined frame (planet, station, traffic) in one view.
- **Files:** `src/render/stationBerthLights.js`, `src/runtime/adventureArrival.js` (or the arrival hook file named in the berth-window brief; the builder names it), `test/helios-arrival-frame.test.mjs` (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** The first Helios arrival of every Adventure run.
- **Check:** Own-tree `node --test test/helios-arrival-frame.test.mjs`; two stills.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-helios-planet-read, fh2-look-world-place-light-rig-from-sky, fh2-look-world-helios-berth-work-lights, fh2-feel-frame-10-camera-request-queue, fh2-content-first-hour-helios-berth-window
- **Wave:** 4
