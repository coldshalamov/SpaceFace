# fh2-content-first-hour-route-test-swarm: One headless test walks the whole Swarm first hour in order

- **Player gets:** Nothing visible; a hand that never arms the next round, a lesson that never retires, a chapter plate that never shows or a death screen that loses the build goes red.
- **Feel / skill / environment:** Feel: the hour holds together. Skill: each marker of skill gain (hand, rank pip, feat, unlock, boss break) is asserted once. Environment: the Foundry.
- **Design call:** A node test drives the sim, no boot, and asserts the ORDER of events and the state at each, never minute stamps (a clock is a proxy; order is the property). The route: title door starts round 1 in one press; round 1 shows one card at a time and the telekinesis card stays until the first throw; the round-1 clear pays a first hand even with zero kills, the break waits and +1 Shot is in it; rounds 2 to 4 each retire one card by use; round 5 Iron Maw clear earns the Maw stencil; rounds 6 to 9 each hand over their answer and round 8 ends in a chaff surge; round 10 Corsair Wing break then the first Bench with BOSS SPOILS; the chapter plate payload appears at round 11; rounds 11 to 14 keep their rule at twelve ranks; a run that reaches god tier carries a build name and feats; death shows the build, the feats, the killer's answer and the next round's question; Again is one key; a banked checkpoint at round 11 deals ten hands; the door names the next goal. Builds `test/helpers/firstHourRoute.mjs` (shared with the Adventure route test).
- **Build:**
  1. Write the helper: seeded wave jumps, hand/pick scripting, event-order recorder.
  2. Write the Swarm test with one assertion group per route step above.
- **Files:** `test/first-hour-swarm-route.test.mjs`, `test/helpers/firstHourRoute.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** CI on the ordinary route.
- **Check:** `node --test test/first-hour-swarm-route.test.mjs`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-one-press-play, fh2-content-first-hour-one-teaching-ledger, fh2-content-first-hour-first-hand, fh2-content-first-hour-first-minute-sounds, fh2-content-first-hour-first-unlocks-table, fh2-content-first-hour-maw-climax, fh2-content-first-hour-rounds-6-9-answer-rocks, fh2-content-first-hour-chaff-surge-payoff, fh2-content-first-hour-corsair-wing-climax, fh2-content-first-hour-first-bench-shelf, fh2-content-first-hour-zone-chapter-plates, fh2-content-first-hour-rounds-11-14-answer-rocks, fh2-content-first-hour-build-name, fh2-content-first-hour-mastery-feats, fh2-content-first-hour-run-over-build-and-again, fh2-content-first-hour-run-over-teach-line, fh2-content-first-hour-checkpoint-catch-up-hands, fh2-content-first-hour-door-goal-line, fh2-content-first-hour-swarm-returning-pilot
- **Wave:** 4
