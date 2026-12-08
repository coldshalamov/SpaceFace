# fh2-converge-audio-legacy-beds-delete: The muted old audio beds are deleted

- **Player gets:** Flight audio starts on Elementary voices with no legacy bed ever sounding: the hum, rope and engine sound the same from second one.
- **Feel / skill / environment:** Feel: one voice for the engine and rope. Skill: tension cues are consistent. n/a environment.
- **Design call:** Built-but-off #19, second half; the mount is `audio-save.aud-engine-mount`, which this job depends on. Delete the legacy continuous beds in `src/audio/audioSystem.js` (`_holdLegacyContinuousSilent` and the bed builders it holds, 47 references) and `elementaryVoices.js:253-256`. Fallback if the Elementary import fails: re-use the recipe loop id the engine bed already names in `elementaryVoices.js` (Grep `recipe`); no new sound is authored. If nothing is named there, the fallback is silence plus one console warning.
- **Build:**
  1. Grep `_holdLegacyContinuousSilent|legacy` in `src/audio`; list references.
  2. Delete the beds and hold; wire the fallback.
  3. Rewrite `test/massline-pause-audio.test.mjs` and others Grep names.
  4. Add `test/audio-no-legacy-beds.test.mjs`: after context creation no legacy bed node exists, and the first tick uses Elementary voices. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/audio/audioSystem.js` (dirty), `src/audio/elementaryVoices.js`, `test/massline-pause-audio.test.mjs`, `test/audio-no-legacy-beds.test.mjs`, other audio tests Grep names. **Lane:** screens
- **Deletes:** The old continuous beds and the muted-hold bookkeeping.
- **Done means on:** Flight audio starts on Elementary voices with no legacy bed.
- **Check:** node --test test/audio-no-legacy-beds.test.mjs and the audio tests; node --check.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** audio-save.aud-engine-mount, fh2-feel-environment-environment-verb-sounds, fh2-content-first-hour-first-minute-sounds, fh2-content-first-hour-sound-beats
- **Wave:** 3
