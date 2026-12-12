# Hear point defence working through a dogfight

`fh2-mix-flak-clarity` · Risk 2 · 75 minutes · Player value 3/5

Make one thing easier to recognise by ear in the existing mix. Bind to real events and release voices on exit. No new music bed or recording. Preserve captions, channel settings and existing priority ceilings.

## Build

Give the existing flak crack priority over distant autocannon thumps when point defence is firing nearby. This is the dry high crack as the near-warning voice. Your own flak stays unboosted, and far flak still yields when the one-shot pool is under pressure.

**Files:** `src/data/audioRecipes.js`, `src/audio/voiceBudget.js`, `src/audio/audioSystem.js`, `test/mix-flak-clarity.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

With autocannons firing beyond point defence range, nearby flak cracks stay countable and distant thumps never swallow incoming missile fire.

Trigger the cue through its live event and listen in the batch mix. Preserve voice priority, mute and captions.
