# fh2-gap-build-round-trip: A build earned in Swarm shows up in the Adventure hangar and a hangar purchase changes the next Swarm run

- **Player gets:** Finish a Swarm run and the rig screen lists your named build with a price tag; buy a part in Adventure and your next Swarm run starts with it.
- **Feel / skill / environment:** Feel: both doors are one game. Skill: your best build is a goal worth chasing. Environment: none.
- **Design call:** One fixture test on the shared profile across both doors: write a Swarm build, read it through the rig screen model, buy an item, start a Swarm run and assert the loadout. Plus an on-screen before/after of the rig screen. No new systems; fix any break the test finds.
- **Build:** 1. Fixture test across both doors. 2. Fix mismatches in the bridge. 3. Screenshot before/after of the rig screen.
- **Files:** `src/data/lineProgression.js`, `src/features/rigWorkshop/persistence.js`, `src/ui/screens/pilotTree.js`, `test/gap-build-round-trip.test.mjs`. **Lane:** sim
- **Deletes:** Any duplicate build record the test finds.
- **Done means on:** Default route across both doors.
- **Check:** `node --test test/gap-build-round-trip.test.mjs`; `node scripts/ui-bench.mjs --shot=rig`
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-god-build-bridge, fh2-feel-swarm-curve-28
- **Wave:** 3

- 12-11 sim manager: the named files are a physical rig workshop, not the fitted-rank bridge; the current adventureAttackReaders explicitly excludes Adventure ranks from Swarm. Swarm boot owner newGameBoot.js is in another agent’s active edit; this needs a rebrief against that live path.
- 12-11 correction after landing (`dd1590c827a`): the round trip runs Swarm → Adventure only. "A hangar purchase changes the next Swarm run" is void — ruled in session: "keep the swarm and adventure separate on most points, I don't see any reason for the adventure mode to affect it", with `04_SWARM.md` §9 and the 12-08 ruling. No Adventure purchase rides into a Swarm run, and `test/gap-build-round-trip.test.mjs` pins that the next run starts bare. What landed: the settle record carries the build's ranks, and the Shipworks Fitted ranks panel lists the best Swarm build with the counter's price for each rank not yet held. Real files: `src/ui/station/screens/shipworks.js`, `src/ui/uiRoot.js`, `src/data/firstHourProfileKeys.js`. The rig stage id is `station-shipworks-fit`; there is no `rig` shot.
