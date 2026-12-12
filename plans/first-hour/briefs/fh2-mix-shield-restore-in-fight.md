# Hear your shield come back during a fight

`fh2-mix-shield-restore-in-fight` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Duck weapon and engine loops briefly under the existing shield-restore voice after a break. This is recovery as a breath in the fight over another hit layer. Threshold flicker admits the restore once per break cycle, and a second break silences it immediately.

**Files:** `src/audio/combatVerbCues.js`, `src/audio/cuePriorityBus.js`, `src/audio/hitVoice.js`, `src/audio/audioSystem.js`, `test/mix-shield-restore-in-fight.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

After a shield collapse in a duel, the restore breathes through weapon noise once and a flickering threshold never machine-guns it.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
