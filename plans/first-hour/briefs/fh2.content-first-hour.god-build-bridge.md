# fh2-content-first-hour-god-build-bridge: Adventure episodes pay the same cards Swarm deals

- **Player gets:** Finishing an Adventure episode pays one fitted rank-1 primitive item (or a crate of two) that goes to Shipworks, and Static names your best Swarm build.
- **Feel / skill / environment:** Feel: the Swarm god build is what Adventure climbs toward, slowly and for keeps. Skill: episodes are the hard-version gates. Environment: you choose the fight (R16).
- **Design call:** Advisor call 2: Adventure buys and fits primitives persistently with one upgrade catalogue; the compiler counts fitted copies plus run records. So no free transient hand and no second engine: each episode completion pays one rank-1 primitive item, consumed by the same compiler as Swarm cards, under the shared rank cap. The four episodes and their completion events are the contract ids `contract_raider_ropework`, `contract_cutter_hail`, `contract_47a_sample`, `contract_black_line` (builder confirms the exact ids from `missionStoryOps.js` and uses the real names). Best Swarm build name is stored in the existing profile record (`profileSettings.js`) with a migration test; Static's line sits in the comms data file that owns Static (`git grep -il "static" src/data` finds `barks.js`-family files; use the one that holds Static's lines). `storySpine.js` is not touched.
- **Build:** 1. Grant item on the four completion events. 2. Store best build name (from the build-name job). 3. Static line. 4. Migration test.
- **Files:** `src/systems/missionStoryOps.js`, `src/save/profileSettings.js`, `src/data/barks.js`, `test/adventure-episode-items.test.mjs`. **Lane:** sim
- **Deletes:** none (the earlier free-hand design is dropped).
- **Done means on:** completing an Adventure episode.
- **Check:** `node --test test/adventure-episode-items.test.mjs`; `npm run -s check:sim`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-27, fh2-content-first-hour-build-name
- **Wave:** 3
