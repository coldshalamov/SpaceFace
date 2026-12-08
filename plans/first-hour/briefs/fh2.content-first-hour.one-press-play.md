# fh2-content-first-hour-one-press-play: Play on the title puts you in Swarm round 1 in one press

- **Player gets:** Press the Swarm door: a short spray-in loading veil and you are in the Foundry, round 1. The Threat pick and wager are not asked on the first run.
- **Feel / skill / environment:** Feel: arcade immediacy. Skill: a returning pilot is in the fight at once. Environment: the first run is the Foundry hall.
- **Design call:** Catalog og.one-press-play; the title keeps its two door panels (keep list). The default route skips the setup screen: Foundry, starter hull, no Threat, no wager on run 1. From run 2 the Threat pick (`run.telemetry.threats`) and the Kiln wager card are offered as the Kiln wager card at round 1 (one card, skippable with the confirm key); nothing is dropped, only moved off the default route. No new room-picker screen: the room is chosen under More. The spray-in veil is owned by the logo/loading job and this job calls it.
- **Build:** 1. Door launches directly with defaults in `crucibleLaunch.js`. 2. Delete the setup screen from the default route only. 3. Wager card at round 1 from run 2. 4. Node test of the door route.
- **Files:** `src/ui/crucibleLaunch.js`, `src/ui/screens/mainMenu.js`, `src/ui/screens/crucible.js`, `test/swarm-door-launch.test.mjs`. **Lane:** screens
- **Deletes:** the intermediate setup screen in the default route.
- **Done means on:** the Swarm title door.
- **Check:** `node --test test/play-route-frame.test.mjs test/swarm-door-launch.test.mjs` (the door reaches the round-1 run state with defaults); then `node scripts/ui-bench.mjs --shot=title --walk`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
