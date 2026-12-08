# fh2-look-world-foundry-light-splat-hdr-lit-deck: The Foundry deck albedo and paint finish the lit-deck work (verify, finish the remainder, close)

- **Player gets:** The unlit deck is dark steel with visible seams, never a black void, and the brightest light pools sit on plate that reads as metal. (The half-float splat map, the 0.18 hemisphere fill and `test/foundry-lit-hall.test.mjs` already landed at HEAD; this job finishes only what is still missing.)
- **Feel / skill / environment:** Feel: a place lit by its own fire and lamps. Skill: pools show where the machines are working. Environment: light on the deck is information about the machines.
- **Design call:**
  - Already at HEAD, do not rebuild: RGBA `HalfFloatType` splat in `foundryEventLight.js`, `FOUNDRY_DECK_FILL_RATIO = 0.18`, `FOUNDRY_HEMI_FILL`, the deck and paint layers carry no `MeshBasicMaterial`. The remaining `MeshBasicMaterial` draws (lamp, hot core, heat, press lamp, tally board) are emissive by design and stay.
  - Remainder, decided: deck albedo linear luminance 0.10 to 0.14 on plate, 0.06 on grating (apply wherever the material is still outside the band); grout lines between plates darker than plate by 35 percent and never below 0.03; paint layers (hazard stripes, stencils) lit, not self-glowing.
  - No navy-wash hunt: if the stills show a wash, the builder names the file and line in the report and removes it in the same change; otherwise nothing.
  - Hall-geometry rule for the whole area: this job edits no geometry, so no rebake. Any job that edits `foundryLevelArchitecture.js`, `foundryOccupancy.js` or hall geometry runs `npm run bake:foundry-light` last and lists the two bake files in Files.
- **Build:**
  1. Read the deck and grating materials in `foundrySet.js` and `foundryStoredLightMaterial.js`; set albedo into the bands above where it is outside them.
  2. Extend `test/foundry-lit-hall.test.mjs`: T4 albedo bands on plate and grating; T5 every deck, paint and grout material is a lit material.
  3. Shoot `foundry-r1-t900` once and open it; deck shows pools and seams, no black.
- **Files:** `src/render/arenaSets/foundryStoredLightMaterial.js`, `src/render/arenaSets/foundrySet.js` (deck material hunks only), `test/foundry-lit-hall.test.mjs`. **Lane:** render
- **Deletes:** Any deck or paint `MeshBasicMaterial` still found (none expected).
- **Done means on:** Every Foundry round.
- **Check:** Own-tree `node --test test/foundry-lit-hall.test.mjs test/foundry-event-light.test.mjs`; one still opened.
- **Budget:** 20 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-foundry-wall-dark-steel, fh2-look-world-foundry-light-bake-ship
- **Wave:** 2
