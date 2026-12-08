# fh2-content-first-hour-kill-record-delete: The unused kill-replay recording leaves the Swarm death path

- **Player gets:** Nothing visible; the death path stops allocating a replay nobody shows.
- **Feel / skill / environment:** Feel: Run Over opens faster. Skill: none. Environment: none.
- **Design call:** Sole owner of this delete (struck from `again-instant`). Keep the fatal-blow data. Keep the Adventure black box (`survivalResults.js:1103`, `uniqueWrecks.js`, `runShareCode.js`, `killReplay.js` itself): those serve ghost wrecks. Delete only the Swarm result path.
- **Build:** 1. In `survivalResults.js` remove `this._lastKillReplay` (lines 699, 845), the `captureKillReplay` call at 845 and the `result.killReplay` block at 1370-1376. 2. Delete `bestMomentFor` (356) and its use at 1278 only if `git grep bestMoment -- src` shows no reader in `crucible.js` (today none); delete its test case in `test/swarm-run-over.test.mjs:8,56-58` and the pin at `test/swarm-first-run-1.test.mjs:370`. 3. Update the `crucible.js:4552` comment.
- **Files:** `src/systems/survivalResults.js`, `src/ui/screens/crucible.js` (comment only), `test/swarm-run-over.test.mjs`, `test/swarm-first-run-1.test.mjs`. **Lane:** sim
- **Deletes:** the Swarm-death kill replay and best-moment recorder.
- **Done means on:** every Swarm death.
- **Check:** `npm run -s check:sim` and `node scripts/engine/behaviour-lock.mjs check` must stay exact (a pure delete moves no replay); the two tests.
- **Budget:** 45 minutes. **Seat:** deepseek
- **Depends on:** fh2-feel-verbs-again-instant, fh2-content-first-hour-one-press-play, fh2-feel-swarm-curve-11, fh2-feel-environment-delete-law-only-rooms-door
- **Wave:** 4
