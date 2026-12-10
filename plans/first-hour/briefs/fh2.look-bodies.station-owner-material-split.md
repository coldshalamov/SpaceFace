# fh2-look-bodies-station-owner-material-split: Civil stations stay clean painted; yards and outlaw stations wear the Foundry look

- **Player gets:** Station kits differ by owner: ivory civil ports, soot-stained yards and outlaw stations in the same worn dark steel as the Foundry walls.
- **Feel / skill / environment:** Feel: ownership shows in material. Skill: read who runs a place before you dock. Environment: trouble looks like trouble.
- **Design call:**
  - Advisor call 2: "materials split by owner. Civil and institutional stations get clean painted plate with livery; yards and outlaws get the worn Foundry look."
  - ONE system, not two: the yard and outlaw class reuses the worn-steel map and instance-tint colour math that foundry-wall-dark-steel gives the Foundry walls (the `wornSteel` option of makeFoundryStoredLightMaterial in foundryStoredLightMaterial.js); it is imported and parameterised, never copied.
  - Owner field: the station entity's `factionId` (the same field paletteFor reads), resolved to a personality by the lookup paletteFor already uses. Class table STATION_SURFACE_CLASS by personality: civil (roughness 0.45, albedo floor 0.32, wear 0, livery band) = lawful, corporate, independent, xenophobic, paper, archivist, clinical_automaton, nacre_precursor, zealot and default; yard (wear 0.70, albedo 0.16, roughness 0.70) = blue_collar and blue-collar; outlaw (wear 0.80, albedo 0.14, roughness 0.75) = pirate, smuggler, saprophyte, pitborn_patchwork.
  - Helios keeps the painted values of helios-civil-paint (it is civil); this table must not overwrite its authored albedo bands.
- **Build:**
1. STATION_SURFACE_CLASS table in src/data/palettes.js (all listed owners), plus the export stationOwnerClass(stationId) returning civil, institutional or yard (outlaw resolves to yard); the screens jobs fh2-look-screens-station-strips-civil and -yard read only this export.
2. Apply in authoredMaterialProfiles.js with the shared worn-steel import.
3. test/station-surface-class.test.mjs: every personality in PAINT_PROFILES maps to a class; Helios resolves civil and keeps its band; a yard station gets the worn program.
4. world-stills adv-helios-station-t500 (civil) and any yard station still available; open them.
- **Files:** src/render/authoredMaterialProfiles.js, src/data/palettes.js, test/station-surface-class.test.mjs. **Lane:** render
- **Deletes:** The one-size station profile.
- **Done means on:** Always on.
- **Check:** node --test test/station-surface-class.test.mjs; stills opened.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-wear-by-class, fh2-look-bodies-helios-civil-paint, fh2-look-bodies-foundry-wall-dark-steel
- **Wave:** 2
