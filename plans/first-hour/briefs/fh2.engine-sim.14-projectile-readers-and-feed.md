# Mines, pilots and stunts can see the same incoming bolts

`fh2-engine-sim-14` · Risk 3 · 80 minutes · Player value 4/5

## Build

Expose a stable active-row visitor on ProjectileStore and use it in perception, mine triggering, nearby charge checks, replay and stunt evidence. Keep entity reads for special ordnance only. Resolve a fresh generation on every delayed witness. Each reader receives a plain bolt once while entity shells still exist.

**Files:** `src/core/projectileStore.js`, `src/combat/stuntProjectileEvidence.js`, `src/systems/mines.js`, `src/systems/impulseCharges.js`, `src/ai/perception.js`, `src/systems/killReplay.js`, `src/systems/tacticalAI.js`, `test/projectile-readers.test.mjs` **Lane:** sim

**Depends on:** fh2-engine-sim-12, fh2-engine-sim-07

## Done in play

Fly one near miss across a mine and a fighter. Retain the dodge, mine response, near miss and replay, with zero entity scans for plain bolts.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Mines, pilots and stunts can see the same incoming bolts · `node --test test/projectile-readers.test.mjs`
