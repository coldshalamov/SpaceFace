# Solve swept bolt contacts from the existing flight columns

`fh2-engine-sim-11` · Risk 3 · 85 minutes · Player value 5/5

## Build

11a–c already supply position, life, generation and combat columns. Use them directly for plain sweeps. Retain the current entity identity for downstream listeners during this conversion. Replace the scratch gather and visit candidates in stable time-of-impact order, including a second surface on a bank. Keep seekers and tetherable ordnance on their body path.

**Files:** `src/core/projectileStore.js`, `src/core/projectileFlight.js`, `src/core/physics.js`, `src/combat/projectileFlight.js`, `test/projectile-sweep-store.test.mjs` **Lane:** sim

**Depends on:** fh2-engine-sim-11c, fh2-engine-sim-39

## Done in play

Fire a piercing bolt across two hulls into a bank, then recycle its slot. Same ordered contacts and damage, no gather of bound rows and no late hit on the new owner.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Solve swept bolt contacts from the existing flight columns · `node --test test/projectile-sweep-store.test.mjs`
