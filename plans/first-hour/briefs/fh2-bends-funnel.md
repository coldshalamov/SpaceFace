# Pull feeds real debris into a moving Plow

`fh2-bends-funnel` · Risk 3 · 90 minutes · Player value 5/5

Make the five base powers useful alone and surprising in combination. Work through normal command bindings, the shared impulse solver and the existing cooldowns. No combo lookup, bonus damage for a named trick or extra button.

## Build

Resolve a held mass once at the mouth. Let field acceleration affect free stock until capture, then use the scoop constraint. On ejection resume normal field influence with no extra impulse.

**Files:** `src/systems/fields.js`, `src/systems/plow.js`, `src/systems/rockCore.js`, `test/bends-funnel.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Pull across the scoop from one side and launch through the other. No doubled collection or unexplained speed spike.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
