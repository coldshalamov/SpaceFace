# fh2-look-screens-station-one-hull-read: The station shows your hull once

- **Player gets:** Docked, hull integrity appears in one place, the dock header's vitals strip that every station screen shows, not three times.
- **Feel / skill / environment:** Feel: a calm port screen. Skill: none. Environment: none.
- **Design call:** Advisor call 3, UI ruling 7: "remove the triplicate hull read-out". Three locations hold it: the dock header vitals (`.sx-dh__vitals` / `.sx-dh__vital` in `stationApp.js`, hull fraction vital near line 1618), the concourse vitals row (`.sx-cc__vitals` in `concourse.js`), and the departure model's Hull line (`departureHullChip` in `stationDepartureModel.js`). The survivor is the dock header strip, because it shows on every station screen. The concourse hull entry and the departure Hull chip go; Fuel and Hold stay. Do not remove the number from the header.
- **Build:**
1. `concourse.js`: remove the Hull item from the vitals row and the `.sx-cc__vitals` rules in `stationStandard.js` that only served it.
2. `stationDepartureModel.js`: remove `departureHullChip` and its use in the departure chips; keep a "hull unsafe" warning only if another chip already owns it (one grep), otherwise drop it with the chip.
3. Leave the header vital in `stationApp.js` unchanged.
4. Update `test/station-concourse.test.mjs` and any `test/station-hub*.test.mjs` that pins the removed lines.
5. Shoot `station-hub,station-hub-first-dock`; open the PNGs and count the hull readouts: one.
- **Files:** `src/ui/station/screens/concourse.js`, `src/ui/station/stationApp.js`, `src/ui/station/stationDepartureModel.js`, `src/ui/orrery/stationStandard.js`, `test/station-concourse.test.mjs`. **Lane:** screens
- **Deletes:** The concourse hull entry and the departure Hull chip.
- **Done means on:** Every dock.
- **Check:** `node --test test/station-concourse.test.mjs`; `node scripts/ui-bench.mjs --shot=station-hub,station-hub-first-dock --walk`.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
