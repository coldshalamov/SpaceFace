# fh2-engine-boot-save-input-40-first-run-graphics-preset: On first launch the game picks Low, Medium or High for your machine once, so the first minute is smooth

- **Player gets:** A weak laptop opens on the Low picture and runs smoothly from the first second; a strong machine opens on High. It is chosen once and never changes during play.
- **Feel / skill / environment:** Feel: the first minute is the one that sells the game, so it must not stutter. Skill: none. Environment: none.
- **Design call:**
- Owner rule: no runtime adaptive quality; preset once (Low/Med/High), make it run correctly, never look bad. Today a fresh profile gets the Balanced preset in Auto mode, whose controller (`qualityModeForVideo`, `applyAutoQualityPreset` in `src/core/videoSettingsDefaults.js`) keeps adjusting during play, and the slow-frame offer only appears after about 20 seconds under 30 fps (`shouldSuggestIntegratedPreset`). That is the first minute of a weak machine.
- Design call: at the very first launch (no saved `video.qualityPreset`), read `detectGpu` once, choose the preset (integrated or software GPU: Low; discrete under 4 GB or under 4 CPU cores: Medium; otherwise High), call `applyQualityPreset` (manual mode) and write `video.firstRunPresetChosen = true`. The settings screen shows the choice and the player may change it; the game never changes it again. The runtime Auto controller path is deleted for new profiles; `qualityModeForVideo` returns manual for any profile carrying the flag, and older profiles keep what they have.
- The preset is applied before the first render so the renderer builds only that tier's programs and textures (no second build). This composes with `fh2-engine-boot-save-input-12`'s program budget.
- **Build:**
1. Add `chooseFirstRunPreset(gpuInfo, cores, memoryGb)` (pure, table-driven) and call it from settings load when the flag is absent.
2. Delete the Auto controller's runtime adjustment hooks in renderer.js (near 11441) and the 20-second slow-frame offer once the preset is chosen by hardware; keep the manual Settings picker.
3. Tests: the chooser table for five machine profiles; applying a preset twice changes nothing; an old profile is untouched.
- **Files:** src/core/videoSettingsDefaults.js, src/render/renderer.js, test/first-run-preset.test.mjs (new). **Lane:** render
- **Deletes:** The runtime Auto quality adjustment (dynamic resolution and hitch governor) for new profiles and the slow-frame offer that exists only to patch it.
- **Done means on:** Every first launch on a fresh profile.
- **Check:** `node --test test/first-run-preset.test.mjs test/no-runtime-quality-adaptation.test.mjs`; look at the Low and High stills with `node scripts/engine/world-stills.mjs` and open them.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
