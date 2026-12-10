# CX-fh2-show-tether-pointer-and-spin-R — Refute the tether pointer pick and held-spin commit
**Changes:** none (read-only review)
**Number:** list of must-fix findings, each with what the player sees
**Budget:** 25 minutes.

Review the commit tagged [fh2:fh2-show-tether-pointer-and-spin] (find it with `git log --grep=fh2-show-tether-pointer-and-spin -1`, use `git show`). Try to REFUTE it against the owner's design:
- F latches the tetherable body CLOSEST to the pointer's world position among bodies in rope reach; no pick radius; no fallback to Tab target or nearest-to-ship while the pointer is active. Preview shows the same body from the same pick function.
- Owner scope: "don't break anything, managing tab target and bullets and the pointer and the tether and what triggers what when or shoots at what where is a clusterfuck waiting to happen". ONLY the F latch pick and its preview may change.
- Held turn on a taut tether holds the spin: radius and angular rate steady, nose on tangent, no drift, both directions, aim pilot or not. Untethered flight must be unchanged.

Specifically answer: does this change what Tab selects, what guns shoot at, what F releases toward, or any input's timing? Any yes is a must-fix. Also check: input.js / inputCapture / simLaneMain / mobile edits (does the new separate pointer field leak into gun aim, lead solver, RMB, throw aim?); the worker (sim lane) path gets the pointer; determinism (state.rng/simTime only); a sticky or stale pointer value after the cursor leaves the canvas; touch/controller path; flightV3 changes affecting non-tethered or non-orbit flight; propulsionKernel change reach. Report findings only, ranked by what the player sees.
