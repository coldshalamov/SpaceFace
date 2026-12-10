# fh2-content-first-hour-helios-berth-window: Docking at Helios is a place, not a cut to panels

- **Player gets:** Docking at Helios shows the berth window onto the bay, then the panels, the same as every other station.
- **Feel / skill / environment:** Feel: arrival. Skill: none. Environment: the Helios bay seen through the glass.
- **Design call:** Advisor call 2: "flip the existing berth window first." `stationBerthStage()` returns the berth stage for every station except `station_helios`. History (commit `e02ee47db13`): Helios was left on its authored harbour painting because the live berth scene read as a dark interior. The painting is good and stays (keep list); the next job `helios-bay-harbour-window` makes the live window show that painting as the view, so the exclusion has no reason left. This job only removes the exclusion and re-pins the test; it lands together with `helios-bay-harbour-window` in one batch, never alone.
- **Build:**
  1. Delete the `stationId !== 'station_helios'` clause in `stationBerthStage()`.
  2. Update `test/station-berth-stage.test.mjs`: Helios returns the berth stage for `concourse`, still null for work doors.
  3. Check `uiStage.js` `releaseUiStagePrewarm('painted-berth')` still reads right when every station has a stage (comment only if the word is now stale).
- **Files:** `src/presentation/stationBerthStage.js`, `test/station-berth-stage.test.mjs`. **Lane:** screens
- **Deletes:** the Helios exclusion.
- **Done means on:** Docking at Helios.
- **Check:** `node --test test/station-berth-stage.test.mjs`.
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
