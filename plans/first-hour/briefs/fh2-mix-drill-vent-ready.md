# Hear when your drill is ready to vent

`fh2-mix-drill-vent-ready` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Admit the existing vent chime only when the player's drill reaches ready, not for unrelated venting elsewhere. This is permission tied to your drill over any reactor vent. Below-threshold heat stays silent, and a fizzle keeps its scrape instead of borrowing readiness.

**Files:** `src/audio/minimalActionAudio.js`, `src/audio/combatVerbCues.js`, `src/data/audioRecipes.js`, `src/audio/audioSystem.js`, `test/mix-drill-vent-ready.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Drilling a seam until venting is safe, the chime arrives once and a subsequent fizzle sounds plainly unsuccessful.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
