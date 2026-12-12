# Shoot a flying enemy sideways into another pack

`fh2-strike-crossfire` · Risk 3 · 90 minutes · Player value 5/5

Hard launches should make a pilot follow the victim with their eyes. Work through impulseKernel, the one tumble controller and the physics command boundary. Preserve the 60 Hz plane, player steering, quiet traffic and real mass. No new control lock on the player.

## Build

Let a real shot impulse redirect a tumbling target without resetting its linear velocity or renewing an entire stun. Keep a hose distinct from a single heavy punch.

**Files:** `src/systems/weapons.js`, `src/combat/attackHit.js`, `src/systems/tumbleStates.js`, `src/combat/impulseKernel.js`, `test/strike-crossfire.test.mjs` **Lane:** sim

**Depends on:** fh2-strike-drift

## Done in play

Fire perpendicular to a thrown hull with both gun classes. Only the heavy shot noticeably bends its path.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
