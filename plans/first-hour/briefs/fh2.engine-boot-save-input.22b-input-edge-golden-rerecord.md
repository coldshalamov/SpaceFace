# fh2-engine-boot-save-input-22b-input-edge-golden-rerecord: The new input timing is recorded as the reference flight, and the old action snapshot is deleted

- **Player gets:** Nothing new; replays now record the exact intent of every tick.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Split out of 22 (critic: the latch plus golden re-record plus 20 repeats is too tight for 90 minutes). 22 lands the latch and the intent frame with tests. This job moves the readers off the old snapshot, deletes it, and re-records.
- `ACTION_KEYS` in `src/core/inputCommandSnapshot.js` is deleted; its readers in `simLaneMain.js` read the packed `INTENT_FRAME`. THIS MOVES SIM: re-record the `check:sim` golden and every lock replay whose taps landed on a multi-tick wake, in a private folder (`--dir=.devshots/lock/<job>`), and copy to `design/program/engine/replays` only at commit after `git log -1 -- design/program/engine/replays` has not moved. Say so in the report.
- Judged by the ported-system rule: every replay deterministic run-to-run (5 repeats, not 20), nothing crashes.
- **Build:**
1. Move the `ACTION_KEYS` readers to the intent frame; delete `inputCommandSnapshot.js` and its test.
2. Re-record the golden and the moved replays; confirm 5 repeats equal.
3. Run the lock check.
- **Files:** src/core/inputCommandSnapshot.js, src/core/simLaneMain.js, src/core/wholeSimBrowserWorker.js, test/input-command-snapshot.test.mjs, design/program/engine/replays/. **Lane:** sim
- **Deletes:** `ACTION_KEYS` and `src/core/inputCommandSnapshot.js`.
- **Done means on:** Every session.
- **Check:** `npm run -s check:sim` after the re-record, 5 repeats equal; `node scripts/engine/behaviour-lock.mjs check`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-22-input-edge-latch-tape
- **Wave:** 3
