# fh2-feel-environment-lagrange-slingshot: Ride the pull around the core and come out fast

- **Player gets:** Skim the core on a sideways pass in the ring between 350 and 750 WU and you come out the other side much faster. Do it with a roped, thrown enemy and he leaves the core like a cannonball into the pack.
- **Feel / skill / environment:** Feel: a gravity assist, the orbit trick every space fan knows. Skill: this is Lagrange's implicit unlock, learnt by watching a rock curve around the core and then doing it yourself. Environment: the same well that eats also launches; the room is one law with two faces.
- **Design call:**
  - Verified at HEAD: `lagrangeSlingshotRead` (`lagrangeCrucible.js:151`, band 350 to 750 WU, 2.5x when tangential speed exceeds radial) has no consumer in `src` (`git grep` finds only the definition and the layout test). It is a reading nobody uses.
  - Consumer rule: once per body per pass, when a body (the player ship, a thrown hull, a loose rock) leaves the band after at least 40 degrees of tangential travel inside it, multiply its tangential velocity component by 1.6 (not the raw 2.5, which would exceed the loose-body speed cap), capped at 900 WU/s for a ship and 1,400 WU/s for a thrown or loose body. Mark the body `slingshot` for 3 s so a hit by it counts as a room hit (cause `body_collision`, "Thrown mass") and gets its normal tumble from `collisionConsequences`.
  - Lead to confirm: the room code's own note says the 2.5 reading is "not an instantaneous velocity grant"; this job deliberately adds a bounded one-shot grant, which is a game-feel call (1.6x, capped) the lead can retune by one number.
  - The impulse goes through the physics owner's intent route (`queuePhysicsImpulse`, one writer per piece of state), never a direct velocity write from the room system.
  - No ring is drawn for the band; the core render job shows the pull.
- **Build:**
  1. Write `test/lagrange-slingshot.test.mjs`: a body on a 600 WU tangential orbit leaves the band at 1.6x tangential speed once; a radially falling body gets no boost; a second pass boosts again; speeds respect the caps.
  2. Add a once-per-pass consumer in `lagrangeCrucible.js` (pure tracker: entry angle, travelled angle, spent flag) and the call site in `swarmArena.js` where the room ticks.
  3. Emit `lagrange:slingshot` for audio and the stencil kill word system (another area wires the word; this job only emits).
  4. Name replays that move; adventure exact.
- **Files:** `src/systems/lagrangeCrucible.js`, `src/systems/swarmArena.js`, `test/lagrange-slingshot.test.mjs` (new), `design/program/engine/replays`. Read only: `src/data/lagrangeLevel.js`, `src/systems/collisionConsequences.js`. **Lane:** sim
- **Deletes:** The unused 2.5 multiplier as a live number if the consumer replaces it; otherwise name it as the ceiling in a comment.
- **Done means on:** A player who orbits the core in Lagrange Rift feels the assist on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/lagrange-slingshot.test.mjs test/lagrange-level-layout.test.mjs; npm run -s check:sim. Never a game boot.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-lagrange-mass-and-rim
- **Wave:** 2
