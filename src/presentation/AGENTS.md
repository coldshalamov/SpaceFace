# Presentation cues

`src/systems/presentationOrchestrator.js` consumes cue recipes and classifiers through
`src/systems/presentationAdapters.js`. `cueArbitration.js` reserves slots in arrival order.

- `causalVfxGrammar.js` describes how contact happened. [Force effects](../render/forceLanguage/AGENTS.md)
  show what's acting. Priority comes from the receipt. Event and entity IDs can differ.
- `throttleAnswer.js` keeps the idle cue and plume on the same clock.
- Lane capacities are camera 3, VFX 8, audio 6, UI 6 and accessibility 6.
  `*.none` is free. `admitStructuralFxCue` accounts for structural effects separately.
