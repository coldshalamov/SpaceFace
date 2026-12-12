# Off-centre hits send a fighter cartwheeling

`fh2-strike-glance` · Risk 3 · 90 minutes · Player value 5/5

Hard launches should make a pilot follow the victim with their eyes. Work through impulseKernel, the one tumble controller and the physics command boundary. Preserve the 60 Hz plane, player steering, quiet traffic and real mass. No new control lock on the player.

## Build

Derive signed angular impulse from contact lever and delivered momentum against inertia. A direct central blow translates more cleanly. Bound spin by the current hitstun law.

**Files:** `src/combat/impulseKernel.js`, `src/systems/tumbleStates.js`, `src/core/physicsAuthority.js`, `test/tumble-anim-1.test.mjs` **Lane:** sim

The gun port already delivers torque at the impact point. The inertial shunt owns its torque too. Preserve those and apply the lever calculation to centred impulse deliveries with known contact geometry. Convert physical Y to the game's opposite yaw sign once. Use the current contact for yaw even when a burst contributes to the stun clock.

**Depends on:** None

## Done in play

Strike both wing tips and the centre at the same speed. Tips spin opposite ways and a grazing nudge leaves control intact.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
