# fh2-content-first-hour-episode-frame-data: An episode is one record shape with a save key that old saves load

- **Player gets:** Nothing visible yet; the table that holds Adventure episodes exists, validates its rows, and every older save loads with no episodes cleared.
- **Feel / skill / environment:** Feel: foundation. Skill: none. Environment: none.
- **Design call:** Advisor call 2: "An Adventure episode is a composed fight using Swarm's encounter grammar at a world place, and the player chooses to enter it (R16)." One record shape in one new data file: `{ id, name, sectorId, siteId, ring: { radiusWu: 900 }, recipe, champion: { affixId } | null, kilnLine, rewardItemId, rewardCr, requires: [] }`, frozen, plus `episodeForSite(siteId)` and `validateEpisode(row)`. The table ships with zero rows; `yard-raid-round` and `sluice-run-episode` add them, and the runner (`episode-frame`) is live the moment a row lands. Save: `mission_save.episodes = {}` registered as a row in `firstHourProfileKeys.js`, entries `{ clearedAt: simTime }` per id. The recipe is built later by the existing `composeEncounter(recipe)`; nothing here calls it.
- **Build:**
  1. Create `src/data/adventureEpisodes.js` with the shape, `validateEpisode`, `episodeForSite`.
  2. Register the `episodes` row in `firstHourProfileKeys.js` (default `{}`).
  3. Test: validator rejects a row with no site or a zero ring; an old mission save without `episodes` loads with `{}`.
- **Files:** `src/data/adventureEpisodes.js`, `src/data/firstHourProfileKeys.js`, `test/adventure-episode-data.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** a new or old Adventure save loading on the ordinary route.
- **Check:** `node --test test/adventure-episode-data.test.mjs test/first-hour-profile-keys.test.mjs`; `npm run -s check:sim`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-profile-keys-one-owner
- **Wave:** 2
