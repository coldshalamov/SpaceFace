# fh2-content-first-hour-episode-frame: An Adventure episode is a composed fight at a world place that you choose to enter

- **Player gets:** Out in a neighbouring sector a marked place holds a real fight. Nothing spawns until you fly into its ring; when the last hull of its cast is down the place goes quiet, Kiln's ledger names what you did, and a rank-1 power item is yours.
- **Feel / skill / environment:** Feel: the Swarm fight at full volume, out in a living system and by your own decision. Skill: you can fly the same fight with a tow, a plough or a coil that a new pilot fights with guns. Environment: the place is the weapon (a yard of loose plate, a river of current), never a scripted trick.
- **Design call:** The runner for the record shape in `episode-frame-data`; one system, no second encounter path: the cast is built by the existing `composeEncounter(recipe)` (`src/systems/encounterComposer.js`, read only) and the words by `describeCast` / `castAnswer`. Rules: (1) nothing spawns while the player is outside `ring.radiusWu` of the site centre (R16); (2) crossing in spawns the cast once, staged at the far rim of the ring, never in the player's face; (3) the cast stays dead until `episode:cleared`, then the site is worked and the ring no longer arms for that save; (4) leaving the ring mid-fight does not despawn the cast; (5) a row with `requires` arms only when every listed id is in `episodes`; (6) completion emits `episode:cleared { id }` and writes `episodes[id] = { clearedAt: simTime }`. The room-kill 2.5x pay law applies (`gameplay.room-kill-pay-both-doors`, not re-implemented). The reward item is granted by `god-build-bridge`; this job emits the event only. This job no longer depends on `47a-towed-sample`: it needs only the cast composer and the save key, so the Adventure rush arrives in wave 2, not last.
- **Build:**
  1. `src/systems/adventureEpisodes.js` (new): subscribe to the player-position tick `adventureArenaSites.js` already uses; arm, spawn, track live cast ids, emit `episode:cleared`.
  2. Register it where `adventureArenaSites.js` is registered (same owner list, same tick slot).
  3. Test with a synthetic record: no spawn outside the ring, one spawn on entry, none on re-entry, `requires` gates it, `episode:cleared` once.
- **Files:** `src/systems/adventureEpisodes.js`, `src/systems/adventureArenaSites.js`, `test/adventure-episodes.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** a new Adventure save flying into an episode ring on the ordinary route; the rows arrive with the next two jobs and the frame is live the moment they land.
- **Check:** `node --test test/adventure-episodes.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check` (no replay flies a ring, so nothing may move).
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-episode-frame-data
- **Wave:** 2
