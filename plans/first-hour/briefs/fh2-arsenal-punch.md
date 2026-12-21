# A cannon turns the lead fighter into the next round

`fh2-arsenal-punch` · Risk 3 · 90 minutes · Player value 4/5

A weapon earns a slot by doing something to the room. Keep the fire compiler, hardpoint size and [R5 firing rules](fh2.refvid.01-gun-reliability.md). Preserve a workable pure-gun build. Every shot that moves mass uses the same impulse path as a throw.

## Build

Move the concussion family's mechanical identity into one launch impulse per real hit. Keep hull damage below the sustained hose. Aim off-centre to impart spin, centre to clear a lane.

**Files:** `src/data/weapons.js`, `src/data/gunFamilies.js`, `src/systems/weapons.js`, `src/combat/impulseKernel.js`, `test/arsenal-punch.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Fire along a file of fighters and at a heavy anchor. Compare displacement and follow-through at equal range.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
