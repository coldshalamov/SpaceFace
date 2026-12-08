# fh2-feel-verbs-tk-fire-freeze: What the telekinesis box holds can burn or freeze

- **Player gets:** With Flame in your build, bodies in your box catch fire before you throw them. With Strong Mind at rank 3, boxed bodies go cold: held solid, and still frozen for the flight.
- **Feel / skill / environment:** Feel: elemental. Skill: both come from cards you earned (Flame, Strong Mind), so a build that stacks them throws burning and frozen mass. Environment: frozen bodies are anvils for `tk-shatter`; burning bodies set the pack they land in alight (`swarm-curve-03` spread).
- **Design call:** Owner 12-07: "freeze, shatter, fire upgrades" (cut Freeze first if late). No new cards: both ride the primitives of advisor call 1. FIRE: if the run holds Flame rank r (r >= 1, `run.primitives`), every body that enters a box gets the existing burning status (`status_burning`, statuses.js; the same source and stacking as a Flame gun hit) for 3 s plus 2 s per rank above 1 (3, 5, 7 s), refreshed while boxed. FREEZE: Strong Mind rank 3 (telekinesis level 4) turns on the existing Cold Grip (`telekinesisHasColdGrip` now also true at that rank; boxed bodies held stopped for `TELEKINESIS_COLD_GRIP_S` = 2 s) and calls the built `applyCryoLock` (cryoLock.js, `CRYO_LOCK_DURATION_TICKS` = 90, 1.5 s) on each body at release, so a thrown body stays frozen through its flight. Fire and freeze cancel: a frozen body puts out its burn, a burning body is not frozen (the existing Cryo-puts-out-Burning rule in statuses.js). Deterministic, state.rng untouched.
- **Build:**
  1. In `src/systems/telekinesis.js` apply the burn at box entry and the cryo lock at release, from held ranks; widen `telekinesisHasColdGrip` in `src/data/telekinesis.js`.
  2. Test `test/tk-elements.test.mjs`: rank-to-duration, cold grip at rank 3 only, cryo applied at release, fire/freeze exclusion.
  3. `npm run -s check:sim`: runs without those ranks must not move.
- **Files:** src/systems/telekinesis.js, src/data/telekinesis.js, src/combat/cryoLock.js, src/combat/statuses.js, test/tk-elements.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Take Flame or Strong Mind 3 in a Swarm run. Lands switched on, no flag.
- **Check:** node --test test/tk-elements.test.mjs; npm run -s check:sim. Coordinate with the active tk-sim seat on telekinesis.js.
- **Budget:** 70
- **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-03, fh2-feel-swarm-curve-06
- **Wave:** 3
