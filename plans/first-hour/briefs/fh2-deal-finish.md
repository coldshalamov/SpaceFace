# Offer the evolution while there is still a fight left

`fh2-deal-finish` · Risk 3 · 90 minutes · Player value 5/5

Make the second choice change how the first one plays. Use the seeded hand in RunSession, the existing three slots and run.pilot.nodes. Never condition enemy strength on the hand. Keep the Adventure pilot separate.

## Build

At the first deal where a named evolution qualifies, let it take the partner slot over a sideways unlock. Break ties by invested points then seeded draw. A decline restores ordinary weights until the build changes.

**Files:** `src/systems/runSession.js`, `src/data/pilotTree.js`, `test/deal-finish.test.mjs` **Lane:** sim

**Depends on:** fh2-content-first-hour-first-hand, fh2-deal-reply

## Done in play

Reach four plus four through real picks. See the earned evolution beside two choices, pass it, then finish the next fight.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
