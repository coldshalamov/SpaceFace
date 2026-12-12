# Watch the impact with one optional action

`fh2-recap-replay` · Risk 3 · 90 minutes · Player value 4/5

Give the player something true to point to after the fight. Derive the sequence from existing stunt, kill and tape records. No new per-tick recording, automatic upload or mid-fight pause. Do not turn an uncertain cause into a claim.

## Build

Expose the retained highlight on the results plate only when the tape covers setup and payoff. Use the recorded view. Never start a second sim or make Retry wait.

**Files:** `src/systems/killReplay.js`, `src/sim/killcamTape.js`, `src/render/killcamStage.js`, `src/ui/screens/crucible.js`, `test/recap-replay.test.mjs` **Lane:** screens

**Depends on:** fh2-recap-star

## Done in play

Replay, skip and retry. A short tape loses the action gracefully. Scrap and victory count do not change.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes. Include check:sim, affected replays and an old fixture for any save change.
