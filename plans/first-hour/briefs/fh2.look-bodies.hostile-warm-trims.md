# fh2-look-bodies-hostile-warm-trims: Every hostile hull lights its trim in the warm family; cool light means you and friends

- **Player gets:** Enemy Wasps and raiders glow ember, amber or crimson; your ship and friendly traffic keep cyan and blue. You sort friend from foe at a glance in a crowd.
- **Feel / skill / environment:** Feel: danger is warm light. Skill: faster target reads in a 40-body fight. Environment: trims are lit sources that fall on the floor around them.
- **Design call:**
  - Advisor call 2: "Hostile trims stay in a warm family; cool colours are reserved for the player and friendlies. Each job gets its own tell (nine kinds share engine_flare today)." This job owns the HUE (the base layer, by weight class). The per-job tell PATTERN (pulse, strobe, marker light) is owned by fh2-feel-swarm-curve-22 and sits on top of this hue; job 22 now depends on this job and must never change hue.
  - Today the base Wasp trim is Material_Emissive_Cyan; `calibrateWaspTrimEmission` (waspTrimEmission.js) quarters its authored intensity at ASSET ADMISSION and stays: one GLB serves the player Wasp and hostile Wasps, so admission cannot know the owner and is NOT where the recolour happens.
  - Where the owner is known: `paletteFor(entity)` in src/render/partsLibrary.js (~20750) already resolves team (`entity.team === 1` is hostile, `0` is the player/free side). It gains `trimEmissive` for hostile hulls from a `HOSTILE_TRIM` table; the per-instance step lives where partsLibrary.js applies the palette to the instance's materials (the same site that calls `cloneMaterialPreservingShaderHooks`, imported at line 159): any material whose authored emissive is a cool hue gets a clone with the warm colour, cached by `(sourceMaterial, trimFamily)`. The player Wasp and friendly hulls take no clone and keep cyan or blue.
  - Three warm values by weight class: fodder ember 0xff6a2a, mid amber 0xffb02e, heavy and boss crimson 0xff3340, applied at the authored (post-calibration) intensity. Weight class comes from the existing dyingHullTier mass cut (light, medium, heavy and capital).
- **Build:**
1. Add HOSTILE_TRIM to src/data/palettes.js and the `trimEmissive` field in paletteFor.
2. In partsLibrary.js, at the palette-to-materials site, recolour cool emissive materials of hostile hulls through a `(sourceMaterial, trimFamily)` clone cache (one clone per source material per family; reuse materialClone.js).
3. Test (test/hostile-warm-trims.test.mjs): a hostile Wasp's emissive is warm for each weight class; the player Wasp keeps cyan; building ten hostile Wasps yields one cloned material per source material per trim family (not ten); a friendly hull is untouched.
4. Open world-stills foundry-r12-t700 and confirm the crowd reads warm.
- **Files:** src/data/palettes.js, src/render/partsLibrary.js, src/render/materialClone.js, test/hostile-warm-trims.test.mjs. **Lane:** render
- **Deletes:** Nothing at admission (calibrateWaspTrimEmission stays, it is the shared intensity calibration). The old cool trim on hostiles is replaced, not kept alongside.
- **Done means on:** Always on for every hostile hull in Swarm and Adventure.
- **Check:** node --test test/hostile-warm-trims.test.mjs through own-tree; world-stills foundry-r12-t700 opened.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** nothing
- **Wave:** 1
