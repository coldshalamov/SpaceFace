# CX-fh2-engine-sim-11b-R — refute commit 73b0a514c6f
**Changes:** read-only refutation, no player change.
**Number:** a concrete failing case or "holds".
**Budget:** 25 minutes.

READ-ONLY: change no tracked file.

Refute commit 73b0a514c6f (bolt flight scalars ttl/radius/spawnTick move into projectile store columns behind entity accessors). What does the player see if wrong? Check: (1) a bolt's lifetime: does it expire at the same tick as before, including after a slot is reused (generation bump) and for stale entity references; (2) the sweep radius used for hits equals the entity radius; (3) save and load of an in-flight bolt keep the saved shape and restore ttl/radius; (4) split/optic children and restored bolts get columns filled; (5) slot leaks (a bolt retired by a path that skips release) that would exhaust the store in a long Swarm run, and what happens at capacity; (6) the physics.js diff keeps CRLF and is small. Run the focused tests through own-tree. Report HOLDS or REFUTED with the concrete case.
