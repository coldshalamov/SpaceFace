# fh2-converge-rerolls-track-retired: The Swarm Hangar never sells Rerolls

- **Player gets:** The Swarm door's Hangar lists only tracks that change a run; no Bounty buys a Rerolls rank the run ignores.
- **Feel / skill / environment:** Feel: honest shop. Skill: none. Environment: none.
- **Design call:** Advisor call 3: "The Swarm setup screen must not sell Rerolls or a Perks loadout the run ignores." The code half has LANDED: `'rerolls'` is already in `RETIRED_STAT_TRACK_IDS` (`src/data/swarmHangar.js:22`) and `activeHangarTracks()` already filters it. What is left is two stale lines and a test. Saved ranks: `migrateHangar` keeps `ranks.rerolls` untouched and `hangarRerollState` reads it, but `runSession` zeroes hangar ranks so it never reaches a run; the rule for a retired track is the same as plating/shield/war_chest/broker/magnet: the rank stays on the profile as a service mark, is ignored, and is never refunded. The Perks row is deleted by `fh2-feel-swarm-curve-10`, not here.
- **Build:**
  1. Fix the doc comment at `swarmHangar.js:205` (`rerolls ... stays live`) to say rerolls is retired with the five stat tracks.
  2. Add `test/swarm-hangar-rerolls-retired.test.mjs`: `activeHangarTracks()` has no `rerolls`; `isRetiredHangarTrack('rerolls')` is true; `migrateHangar({ranks:{rerolls:3}})` keeps rank 3 unchanged (message: "rerolls are retired: the run never reads them, the saved rank is a service mark").
  3. Fix any hangar test that still buys a Rerolls rank (Grep `rerolls` in the three tests below).
- **Files:** `src/data/swarmHangar.js`, `test/swarm-hangar-rerolls-retired.test.mjs`, `test/fb-swarm-hangar-bank.test.mjs`, `test/swarm-hangar-hull-rack.test.mjs`, `test/crucible-swarm.test.mjs`. **Lane:** sim
- **Deletes:** The stale comment and any test that buys the dead track.
- **Done means on:** The Swarm door Hangar lists only tracks that change a run.
- **Check:** node --test on the four tests above; npm run -s check:sim (exact: comment and test only).
- **Budget:** 20 minutes. **Seat:** zcode
- **Depends on:** none
- **Wave:** 0
