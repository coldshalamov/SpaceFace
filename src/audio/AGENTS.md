# Audio

`audioSystem.js` starts one AudioContext after a gesture and mixes outside the simulation.
`state.audioRuntime` stays out of snapshots.

- `synth.js` creates voices. `sampleLibrary.js` manages samples. Recipes live in `src/data/audioRecipes.js`.
- For doubled sounds, check `VERB_CUE_OWNED_BY` in `combatVerbCues.js`.
  `hitVoice.js` admits one voice per layer and target every 40 ms.
- `cuePriorityBus.js` ducks only weapon and engine loops. Massline release and break have distinct sounds.

Noise buffers and station ambience can use cosmetic randomness. Fixed ticks use seeded randomness.
[Audio overview](../../docs/systems/audio.md)
