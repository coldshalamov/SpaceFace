# Challenge a friend to the room that beat you

`fh2-recap-rematch` · Risk 3 · 90 minutes · Player value 4/5

Give the player something true to point to after the fight. Derive the sequence from existing stunt, kill and tape records. No new per-tick recording, automatic upload or mid-fight pause. Do not turn an uncertain cause into a claim.

## Build

Let results reuse the existing challenge seed and arena explicitly. Validate a short versioned course code before launch. Mark a rematch using existing record eligibility and start with no borrowed stats.

**Files:** `src/ui/crucibleLaunch.js`, `src/ui/screens/crucible.js`, `src/systems/survivalRecords.js`, `src/data/swarmQuickStart.js`, `test/recap-rematch.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Enter the code on a fresh profile. The opening is recognisable, choices remain free and an unsupported version cannot corrupt a run.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes. Include check:sim, affected replays and an old fixture for any save change.
