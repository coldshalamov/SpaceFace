# fh2-look-world-place-light-rig-from-sky: In Adventure the key light on every hull comes from the visible sun

- **Player gets:** In Adventure places the lit edge of your ship, the station and the rocks faces the star you can see, and the fill takes the nebula colour. Every glow has a source you can point at.
- **Feel / skill / environment:** Feel: a coherent place, not a lit scene. Skill: you read the sun from every hull and can fly into a rock's shadow. Environment: edges follow the sky.
- **Design call:**
  - README: "every glow has a source you can point at". Today the hull key is a fixed rig per mood (`LOOK_BASE.rig`) and the background draws its own sun, so they disagree.
  - One source of truth: `background.lightAngle` already in each sector profile in `src/data/sectorVisualProfiles.js` (for example Helios 3.05 or 0.588 by sector). At sector load the renderer (where `beginLookMood(resolveLookMoodId(profile), ...)` is called, `renderer.js` about line 31898) also calls one setter `setLookKeyAngle(angle | null, fillColor | null)` in `look.js`; it writes two uniforms, no per-frame sampling, no shadow-map change. Fill colour is the profile's nebula tint (the background spec colour already authored), not a sampled panorama.
  - How look.js tells Adventure from Swarm: by profile, never by a run flag. The override applies only when the profile has a finite `background.lightAngle` AND its resolved mood does not set `keyAngle` itself. Moods that author their own light (`cold_drift`, `sodium_yard`, `void_signal`) set `keyAngle: 'authored'` in `lookMoods.js` and are untouched. Swarm arena profiles carry no `background.lightAngle`, so they are untouched by construction.
  - Ease 1.5 s on sector change through the existing `beginLookMood` seconds parameter.
- **Build:**
  1. `look.js`: add `setLookKeyAngle` and the two uniforms; `lookMoods.js`: add `keyAngle: 'authored'` to the three moods.
  2. `renderer.js` sector-load call site: pass the profile's angle and tint (one hunk).
  3. `test/look-sky-light.test.mjs` (new): Adventure key equals the profile angle; a Swarm profile (no angle) is unchanged; a mood with `keyAngle: 'authored'` is unchanged; ease is monotone and ends exactly on target.
  4. Shoot `adv-helios-traffic-t800` and `adv-helios-station-t500`; open both.
- **Files:** `src/render/look.js`, `src/data/lookMoods.js`, `src/render/renderer.js` (the one sector-load hunk), `test/look-sky-light.test.mjs` (new). Read only: `src/data/sectorVisualProfiles.js`. **Lane:** render
- **Deletes:** The fixed Adventure key direction.
- **Done means on:** Every Adventure sector with a background light angle.
- **Check:** Own-tree `node --test test/look-sky-light.test.mjs`; two stills opened by eye.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-helios-planet-read
- **Wave:** 3
