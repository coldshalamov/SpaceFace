# fh2-gap-accessibility-pack: Settings you can read and play with: remap keys, colour-blind-safe marks, shake and flash reduction, UI scale, captions for key sounds

- **Player gets:** Settings gains Controls (rebind every key and pad button), Vision (colour-blind preset, shake and flash sliders, UI scale 80-130%) and Hearing (visual cues and captions for the key sounds). Defaults are sane and on.
- **Feel / skill / environment:** Feel: everyone gets the same fight. Skill: marks stay readable so skill is not gated by colour vision. Environment: none.
- **Design call:** Hostile, friendly and pickup marks keep their silhouettes as the primary read (hostile = spiked bracket, friendly = round, pickup = diamond) and colour is secondary. The colour-blind preset swaps hostile red/orange to a vermilion plus blue pair; default Off. Shake default 100%, flash default 100%, reduced preset 25% and 40%. UI scale default 100%, step 10. Captions: `recipeCaptions.js` shows a one-line caption for hail, lock break, boss phase and hand deal, on by default for those four.
- **Build:** 1. Rebind store keyed by action in `src/ui/bindings.js`, conflict warning, Reset. 2. Vision section writing settings consumed by `accessibility.js`, `textScaleOwner.js` and the hostile mark palette. 3. Shake and flash multipliers read by the camera and flash overlays. 4. Hearing section wires `recipeCaptions.js` to the four events. 5. Fixture test for rebind persistence and palette swap.
- **Files:** `src/ui/screens/settings.js`, `src/ui/bindings.js`, `src/ui/accessibility.js`, `src/ui/textScaleOwner.js`, `src/audio/recipeCaptions.js`, `src/save/profileSettings.js`, `test/gap-accessibility-pack.test.mjs`. **Lane:** screens
- **Deletes:** The scattered one-off accessibility toggles that now live in Vision and Hearing.
- **Done means on:** Open Settings from title or pause; every control works and persists.
- **Check:** `node --test test/gap-accessibility-pack.test.mjs`; `node scripts/ui-bench.mjs --shot=settings` and `--walk`
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-sizes-pause-settings-save, fh2-engine-boot-save-input-42-save-newer-build-and-settings-shape
- **Wave:** 2
