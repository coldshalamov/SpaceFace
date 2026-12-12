# Cut an arc in the yellow fighter and all three starters

Under forward power the inside wing should lead the nose around a bend. The Hitch carves a forgiving arc. The Wasp snaps into a short hook and can counterturn. The Mule takes a set, carries a load through the corner and has to plan its exit. The triangular Hornet is a different machine, a banked interceptor that rolls into a sustained track.

The assisted gravimetric drive chased a previous heading while yaw ran free. Use the same nose-to-path lead law as reaction ships, include the current turn in the velocity request and keep it inside the drive’s force budget. Keep neutral flips, brake, unassisted drift, orbit, fresh external momentum and boost limits. A ship’s center follows its collision body. Never slide its painted mesh away from its guns. Check arc, lateral slip, speed, aim release and countersteer.

- **Files:** `src/core/flight/propulsionKernel.js`, `src/data/flightFeelEnvelopes.js`, `test/helm-turn.test.mjs`

**Check** `node --test test/helm-turn.test.mjs` · tier 3 · sim · 75 min
