# Scrap buys an actual change of mind

`fh2-deal-redraw` · Risk 3 · 90 minutes · Player value 5/5

Make the second choice change how the first one plays. Use the seeded hand in RunSession, the existing three slots and run.pilot.nodes. Never condition enemy strength on the hand. Keep the Adventure pilot separate.

## Build

Exclude the three just shown from the paid redraw where legal, then backfill the minimum overlap. Do not charge for a hand identical as a set. Show an exhausted pool as unavailable before purchase.

**Files:** `src/systems/runSession.js`, `src/ui/pilotCards.js`, `test/deal-redraw.test.mjs` **Lane:** sim

**Depends on:** fh2-content-first-hour-first-hand

## Done in play

Spend exactly one reroll price on a full pool and try again with only three eligible cards. Verify wallet and pending hand.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
