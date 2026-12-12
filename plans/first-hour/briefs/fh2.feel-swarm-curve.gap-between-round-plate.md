# Give the hand room to breathe and a fast way back in

`fh2-gap-between-round-plate` · Risk 3 · 60 minutes · Player value 4/5

## Build

Replace the ten-second forced decision with one breath in the existing round transition. Keep the hand paused until the pilot chooses. Use its focus strip for a single next-round clue. With no pending choice, offer immediate advance and keep the ordinary automatic cadence. No timeout during reading, remapping, focus loss or a Bench visit.

**Files:** `src/ui/swarmHudLayer.js`, `src/ui/swarmTeaching.js`, `src/ui/pilotCards.js`, `src/ui/screens/crucibleDraft.js`, `src/systems/survivalRun.js`, `test/gap-between-round-plate.test.mjs` **Lane:** screens

**Depends on:** fh2-feel-swarm-curve-05, fh2-feel-swarm-curve-30, fh2-gap-rounds-1-5-table

## Done in play

Leave a hand open beyond ten seconds. No forced pick or live damage. Pick once, then skip a later empty breath with pad, touch or keyboard.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes. Include check:sim, affected replays and an old fixture for any save change.
