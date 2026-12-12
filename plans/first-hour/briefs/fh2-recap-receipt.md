# Copy the build you actually flew

`fh2-recap-receipt` · Risk 3 · 90 minutes · Player value 4/5

Give the player something true to point to after the fight. Derive the sequence from existing stunt, kill and tape records. No new per-tick recording, automatic upload or mid-fight pause. Do not turn an uncertain cause into a claim.

## Build

Offer a local plain-text build receipt using actual hull, arena, capped rank counts and round. Include no account, hidden seed data or save id. Provide selectable text if clipboard access fails.

**Files:** `src/ui/screens/crucible.js`, `src/ui/screens/resultsSheet.js`, `src/data/swarmRanks.js`, `src/systems/survivalResults.js`, `test/recap-receipt.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Lose at the first boss and copy the receipt. Check every rank against the last hand and keep Retry focused.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes. Include check:sim, affected replays and an old fixture for any save change.
