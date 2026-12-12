# The missing note tells you the screen broke

`fh2-cutoff-breath` · Risk 2 · 75 minutes · Player value 4/5

Use existing cue buses and pooled voices. The audible phase must agree with the visible one, pause, duck and stop with the same owner. Do not add routine radio lines to every kill.

## Build

Resolve the screen's existing firing cadence into a narrow held tone underneath the burst. On a stolen or broken post cut it early with a single short suction sound. Keep the normal fade for clean release.

**Files:** `src/audio/audioSystem.js`, `test/cutoff-breath.test.mjs` **Lane:** render

**Depends on:** fh2-flightline-silence

## Done in play

A player looking at their own ship hears the window open. Overlapping screens cannot leave a stuck tone.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
