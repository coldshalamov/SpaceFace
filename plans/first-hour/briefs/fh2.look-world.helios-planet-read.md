# fh2-look-world-helios-planet-read: The Helios planet is a world: lit limb, ring shadow, and large enough not to read as a sticker

- **Player gets:** The ringed giant behind Helios has a bright atmosphere rim where the sun grazes it, a ring that shadows the planet and a planet that shadows its ring, and it is big enough to feel like a place you are parked under.
- **Feel / skill / environment:** Feel: a calm working harbour under a huge planet. Skill: the terminator and rim point at the sun, which the hull key light shares (`fh2-look-world-place-light-rig-from-sky`). Environment: the planet is a light source you can point at.
- **Design call:**
  - Keep list: nebula and ringed planet stay; this adds. Corrected against HEAD: `planetFactory.js` already has a terminator (about line 147), a Fresnel rim and an atmosphere shell; `spaceBackground.js` already has a terminator on the painted impostor (about line 89) and `PLANET_PAR = 0.055`. Do not lower parallax; the 0.02 idea is dropped. The "sticker" cause is size and missing ring shadow, not a missing terminator.
  - Decided: (1) the painted path (`paintedPlanets.js`, used at Helios) gets the factory's rim and terminator through ONE shared function exported from `planetFactory.js` (a `planetLimbShading` GLSL chunk plus a uniform setter); the duplicate rim and terminator code in `spaceBackground.js`'s impostor is deleted and calls the shared chunk; (2) add only what neither has: ring shadow on the body and planet shadow across the ring, analytic in the fragment shader; (3) the Helios profile's planet diameter grows by 1.35x in `sectorVisualProfiles.js` (the background spec), with `PLANET_PAR` kept at 0.055 or raised, never lowered.
  - Sun direction is the profile's `background.lightAngle` (`sectorVisualProfiles.js`), the one source (also read by the light rig job).
  - No new texture assets.
- **Build:**
  1. Extract the rim and terminator into one exported chunk in `planetFactory.js`; use it from `paintedPlanets.js` and replace the impostor copy in `spaceBackground.js`.
  2. Add ring-shadow and planet-shadow terms.
  3. Scale the Helios planet in the profile.
  4. `test/painted-planet-read.test.mjs` (new): painted material exposes the sun uniform equal to `lightAngle`; `PLANET_PAR >= 0.055`; only one definition of the limb chunk in `src/render` (text-scan of the three files).
  5. Shoot `adv-helios-station-t500`; open it.
- **Files:** `src/render/paintedPlanets.js`, `src/render/planetFactory.js`, `src/render/spaceBackground.js`, `src/data/sectorVisualProfiles.js` (the Helios planet size only), `test/painted-planet-read.test.mjs` (new). **Lane:** render
- **Deletes:** The duplicate rim and terminator shader code in the second of the two files.
- **Done means on:** Every Adventure sector with a painted planet.
- **Check:** Own-tree `node --test test/painted-planet-read.test.mjs`; one still opened by eye.
- **Lead amendment (12-09, verified at HEAD — overrides stale lines above):**
  1. **Seat: deepseek 3D route** (`opencode run -m opencode/deepseek-v4.1-flash-free`, iterate on adv-helios-station-t500 stills several rounds). Audit reprioritizes playerValue 3->2.
  2. **Sun source corrected:** Helios hero light is `background.composition.signatureHero.lightAngle: 3.05` (sectorVisualProfiles.js:106), consumed spaceBackground.js:2946-47/:1920. Generic planets random lightAngle — Helios hero only gets this treatment unless mechanism naturally generalises from same field.
  3. **Ring shadow scope = painted sprite path only:** procedural bake PLANET_FRAG already has planet-shadow-across-ring (:1089-1093) + terminator + Fresnel. Missing only on painted path (PLANET_STYLE_GLSL:73-103 body-only shading, ring art unchanged). Do not touch bake.
  4. **Disc-space helper, not sphere shader drop-in:** planetFactory terminator is 3D-sphere (dot(N,uSunDir), view Fresnel); painted path reconstructs disc normal vec2 (spaceBackground.js:95-102 uPLightDir/uPDiscR). Author disc helper there; paintedPlanets.js has no shader (texture/diameters only) — justify any edit there or drop it. Third copy planetSiteVisual.js:131 exists — leave it, note in report.
  5. **Size/clamp decided:** raise frac clamp 0.34 -> 0.40 in sectorVisualProfiles resolver so Helios 0.28 x 1.35 = 0.378 actually lands; update pinned tests (sector-visual-profiles, x1-one-sun) with rule stated. PLANET_PAR >= 0.055 kept.
  6. **Test corrected:** painted uniform reachable via userData.sfPlanetStyle.uPLightDir after spawn (spaceBackground:2921,2948); PLANET_PAR non-exported = text-scan only; DROP "only one limb chunk in src/render" (ATMSHELL_FRAG, bake Fresnel, planetSiteVisual legitimately remain) — assert painted-path disc helper defined once instead. Deletes line revised likewise: no wholesale limb-chunk deletion.
- **Budget:** 80 minutes. **Seat:** deepseek (amended)
- **Depends on:** none
- **Wave:** 3
