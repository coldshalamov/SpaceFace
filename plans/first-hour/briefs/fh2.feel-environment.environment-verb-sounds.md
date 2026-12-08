# fh2-feel-environment-environment-verb-sounds: The furnace, press, crusher, crane and coil each have a voice

- **Player gets:** A hull swallowed by the furnace, pressed, crushed or flattened makes a distinct heavy sound; the crane siren warns before the billet drops; the Arc Coil strike cracks and the Gravity Core pulls with a low swell. No environment kill is silent.
- **Feel / skill / environment:** Feel: the machine is a character with a voice. Skill: the sound is the cue to time a throw. Environment: every sound has a visual twin (the marking light, the scorch, the arc).
- **Design call:**
  - Same recipe path as `fh2-feel-verbs-hero-sound-recipes`: generator wavs under 60 KB, rows in `audioRecipes.js` with a `twin` field, registered in `sampleLibrary.js`; no new audio system.
  - Six recipes: `furnace_swallow` (low roar rising then cut), `press_slam` (sheet-metal thud, 90 ms), `crusher_bite` (grind and crack), `billet_land` (deep thud with floor ring), `crane_siren` (two-tone, 4 s, matches the amber drop-zone light), `coil_strike` (electric crack, 6 voices cap). Gravity pull swell reuses the `hazard:totemHum` pitch path.
  - Triggers: `foundry:machineClock` kill phases for the machines, `foundry:craneWarning` and `foundry:craneDrop` for the crane, `hazard:arcDischarge` for the coil, wired in `audioSystem.js` beside the existing `foundry:gate` and `hazard:totemHum` handlers.
- **Build:**
  1. Add the six recipes to the generator and regenerate only the new wavs into `assets/audio/feel/`.
  2. Add the recipe rows with twins and the `audioSystem.js` handlers.
  3. Extend `test/audio-visual-twin.test.mjs` so every new recipe names a twin and every trigger event has a handler.
- **Files:** `assets/audio/generate-samples.mjs`, `assets/audio/feel/` (new files), `src/audio/sampleLibrary.js`, `src/data/audioRecipes.js`, `src/audio/audioSystem.js`, `test/audio-visual-twin.test.mjs`. **Lane:** assets
- **Deletes:** Nothing.
- **Done means on:** Machine kills, the crane and the coil play their sounds on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/audio-visual-twin.test.mjs test/sample-library*.test.mjs. Never a game boot.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-feel-verbs-hero-sound-recipes, fh2-feel-environment-foundry-machines-catch-throws
- **Wave:** 2
