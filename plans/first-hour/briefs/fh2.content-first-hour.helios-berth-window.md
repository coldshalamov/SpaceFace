# fh2-content-first-hour-helios-berth-window: Docking at Helios is a place, not a cut to panels

- **Player gets:** Docking at Helios shows the berth window onto the bay, then the panels.
- **Feel / skill / environment:** Feel: arrival. Skill: none. Environment: Helios bay.
- **Design call:** Advisor call 2: flip the existing berth window first. `stationBerthStage()` returns the berth stage for every station except `station_helios` (line 48); the builder reads `e02ee47db13`, takes one still of Helios with the window on, then removes that exclusion and polishes that one bay from the still.
- **Build:** 1. Still with the exclusion off. 2. Remove it. 3. One bay polish from the still. 4. Test Helios returns the stage.
- **Files:** `src/presentation/stationBerthStage.js`, `test/station-berth-stage.test.mjs`. **Lane:** screens
- **Deletes:** the Helios exclusion
- **Done means on:** Docking at Helios.
- **Check:** `node --test test/station-berth-stage.test.mjs`; open the still.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
