# fh2-content-first-hour-chaff-surge-payoff: Twice a zone a stream of chaff comes through the gate for your build to eat

- **Player gets:** In the last twenty seconds of rounds 8 and 14 a dense stream of cheap Wasps pours through the gate. A player holding bounce, pierce and extra shots watches the screen fill and the stream melt; a player with a bare gun is pushed hard.
- **Feel / skill / environment:** Feel: the payoff beat of the power curve, "the screen is filled with shots", with an enemy that exists to be mown. Skill: the surge measures the build and the rope; roped bodies plough the stream. Environment: the gate funnel is the lane the stream uses, so a thrown rock down the lane is the hero move.
- **Design call:** Advisor call 1 hull cap (30 live hulls) and the owner's "combining powerups" curve; the room is kept comprehensible at 30. Rule: a `surge` is an event card in the existing event table (`src/data/swarmEvents.js`, the same seam course twists use) that spawns 18 `rush`-job fodder Wasps at 0.5 s intervals starting 20 s before the round's clock ends, never in a boss round (5, 10, 15) and never in a round whose twist already owns the gate (12 Delivery, 16 Rush Hour). They count toward the 30-hull cap and are refused past it (the planner already enforces the ledger ceiling, `content.dir-enforce-ledger`). Pay: surge kills are fodder pay but chain normally, so a long chain through the stream is the reason the 25-chain feat is reachable. The surge never raises round difficulty for the following round (`fh2-feel-swarm-curve-19` owns the ramp). Rounds named: 8 and 14 for the first hour; the table also lists 18 and 24 for the climb.
- **Build:**
  1. Add the `surge` card row and its spawn rule in `swarmEvents.js`, with the round list `[8, 14, 18, 24]`.
  2. Make the planner treat it as a card (no new spawner): reuse the gate spawn the round's own cast uses.
  3. Test: surge appears exactly on those rounds, never on a boss round or a gate-twist round, never past 30 live hulls, and a seeded run replays identically.
- **Files:** `src/data/swarmEvents.js`, `src/systems/survivalWavePlanner.js`, `src/systems/survivalWave.js`, `test/swarm-chaff-surge.test.mjs` (new). **Lane:** sim
- **Deletes:** none.
- **Done means on:** Swarm rounds 8 and 14 on the ordinary route.
- **Check:** `node --test test/swarm-chaff-surge.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check` (re-record swarm replays that reach round 8 and say so).
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-13, fh2-feel-swarm-curve-16
- **Wave:** 3
