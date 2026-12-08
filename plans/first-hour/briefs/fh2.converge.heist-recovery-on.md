# fh2-converge-heist-recovery-on: Failing the Tethys heist gives one cheaper recovery job

- **Player gets:** Lose the Tethys capsule-run heist and the board offers one reduced-stake recovery job instead of nothing. Failure moves the story forward.
- **Feel / skill / environment:** Feel: a failed run is a setback with a way back, never a dead end. Skill: none. Environment: the Tethys contact keeps talking.
- **Design call:** Advisor call 3: "Heist recovery (#29): ON, then delete the flag, after the show." Mechanism, exactly: `recoveryEnabled` is authored per-offer data, not a global switch. `src/data/heistMission.js:216` (`PQ019C_HEIST_TUNING.recoveryEnabled`) goes `false` to `true`; `:283` keeps `isRecovery ? false : PQ019C_HEIST_TUNING.recoveryEnabled`, so a recovery offer never spawns another recovery. The Breakaway tuning (`:366`, read at `:493`) stays `false`: that slice has no retry. `missions.js:2253` and `heistMissionRuntime.js:140/:1329` already read the per-offer value and need no change. "Then delete the flag" means: delete the stale comment calling off an authored choice, and delete `PQ019C_HEIST_TUNING.recoveryEnabled` only if, after the flip, no other offer reads it (it is data on a live path, so most likely it stays as data); say which in the report.
- **Build:**
  1. Flip `:216` to `true`; fix the comment that says retry is off.
  2. Rewrite `test/pq019c-heist-tuning.test.mjs` and any heist test that pins `recoveryEnabled === false` for the first-hour heist, message "failing the first heist offers one reduced recovery".
  3. Add one assertion in `test/pq019c-heist-mission.test.mjs`: failing the heist yields exactly one recovery offer; failing that offer yields none.
- **Files:** `src/data/heistMission.js`, `test/pq019c-heist-tuning.test.mjs`, `test/pq019c-heist-mission.test.mjs`, `test/pq019c-heist-routes.test.mjs`. **Lane:** sim
- **Deletes:** The "off was authored" comment and the dead off value.
- **Done means on:** A failed Tethys heist on the ordinary route yields one cheaper recovery job on the board.
- **Check:** node --test test/pq019c-heist-tuning.test.mjs test/pq019c-heist-mission.test.mjs test/pq019c-heist-routes.test.mjs test/pq019c-heist-save-reload.test.mjs; npm run -s check:sim (exact unless a replay fails a heist).
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
