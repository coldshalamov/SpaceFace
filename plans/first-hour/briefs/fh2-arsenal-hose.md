# A burst cuts a clean opening without scattering the pack

`fh2-arsenal-hose` · Risk 3 · 90 minutes · Player value 4/5

A weapon earns a slot by doing something to the room. Keep the fire compiler, hardpoint size, energy and heat rules. Preserve a workable pure-gun build. Every shot that moves mass uses the same impulse path as a throw.

## Build

Keep rapid-fire pressure thermal. Clamp the family's accumulated cosmetic recoil at its existing muzzle, with negligible target displacement per burst. Reward letting off before lockout with normal heat recovery.

**Files:** `src/data/weapons.js`, `src/combat/attackHit.js`, `src/systems/weapons.js`, `test/arsenal-hose.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Hold on a light target through a burst, vent and resume. Do not turn a stream into a hidden cannon.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
