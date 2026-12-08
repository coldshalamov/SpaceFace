# fh2-content-first-hour-one-press-play: Play on the title puts you in Swarm round 1 in one press

- **Player gets:** Press the Swarm door: the existing loading cover and you are in the Foundry, round 1. The Threat pick and wager are not asked on your first run.
- **Feel / skill / environment:** Feel: arcade immediacy. Skill: a returning pilot is in the fight at once. Environment: the first run is the Foundry hall.
- **Design call:** Catalog og.one-press-play; the title keeps its two door panels (keep list). The default route skips the setup screen: Foundry, starter hull, no Threat, no wager while `crucible_meta.runsStarted` is 0. `runsStarted` is a new Swarm meta counter owned by `profile-keys-one-owner` (default 0, so every old save counts as a first run only if it truly has none; an old save with records but no counter is treated as having started at least one: the loader sets 1 when `bestWave > 0`). It increments once per launched run in `crucibleLaunch.js`. From run 2 the door shows ONE card before round 1, the run-2 card: the Threat pick (`run.telemetry.threats`) as a row of choices, skippable with the confirm key, and an empty wager slot that `kiln-wager-and-run-over-line` fills later. This card is the one new screen this job builds; nothing is dropped, it is moved off the first-run route. No room-picker screen: the room is chosen under More. Loading: the existing loading cover only. Do not call a spray-in veil: no job owns one, so none is assumed; `fh2-feel-verbs-again-instant` owns the cover length and this job uses its result (same file `crucibleLaunch.js`, so this job depends on it and rebases on its hunks). Input reach: the run-2 card takes confirm/skip on keyboard, controller and touch (`input-reach-new-screens` walks it).
- **Build:**
  1. Door launches directly with defaults in `crucibleLaunch.js`; increment `runsStarted` there.
  2. Delete the setup screen from the default route only (`crucible.js`, `mainMenu.js` routing).
  3. Build the run-2 card (Threat row + empty wager slot, one skip key) shown when `runsStarted >= 1`.
  4. Node test of the door route: run 1 reaches the round-1 state with defaults, run 2 shows the card, the skip key starts the run.
- **Files:** `src/ui/crucibleLaunch.js`, `src/ui/screens/mainMenu.js`, `src/ui/screens/crucible.js`, `test/swarm-door-launch.test.mjs`. **Lane:** screens
- **Deletes:** the intermediate setup screen on the default route.
- **Done means on:** the Swarm title door.
- **Check:** `node --test test/play-route-frame.test.mjs test/swarm-door-launch.test.mjs`; then `node scripts/ui-bench.mjs --shot=title --walk`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-verbs-again-instant, fh2-content-first-hour-profile-keys-one-owner
- **Wave:** 1
