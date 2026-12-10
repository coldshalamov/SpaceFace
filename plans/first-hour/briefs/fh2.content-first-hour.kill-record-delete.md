# fh2-content-first-hour-kill-record-delete: The unused kill-replay recording leaves the Swarm death path

- **Player gets:** Nothing visible; the death path stops allocating a replay nobody shows.
- **Feel / skill / environment:** Feel: Run Over opens faster. Skill: none. Environment: none.
- **Design call:** Sole owner of this delete (struck from `again-instant`). Keep the fatal-blow data. Keep the Adventure black box (`uniqueWrecks.js`, `runShareCode.js`, `killReplay.js` itself): those serve ghost wrecks. Delete only the Swarm result path. Delete by symbol, never by line number (the files move under other jobs). This job edits `crucible.js` and `survivalResults.js`, so it runs after every job that edits them first (listed in Depends) and is an in-process lane build, not deepseek, to avoid shared-file hunks.
- **Build:**
  1. In `survivalResults.js` remove the `_lastKillReplay` field and every read and write of it, the `captureKillReplay` call and the `result.killReplay` block.
  2. Delete `bestMomentFor` and its use only if `git grep bestMoment -- src` shows no reader in `crucible.js`; delete its test case in `test/swarm-run-over.test.mjs` and the pin in `test/swarm-first-run-1.test.mjs` (find both by the symbol name).
  3. Update the stale comment in `crucible.js` that names the kill replay.
- **Files:** `src/systems/survivalResults.js`, `src/ui/screens/crucible.js`, `test/swarm-run-over.test.mjs`, `test/swarm-first-run-1.test.mjs`. **Lane:** screens
- **Deletes:** the Swarm-death kill replay and best-moment recorder.
- **Done means on:** every Swarm death.
- **Check:** `npm run -s check:sim` and `node scripts/engine/behaviour-lock.mjs check` must stay exact (a pure delete moves no replay); the two tests.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-verbs-again-instant, fh2-content-first-hour-one-press-play, fh2-feel-swarm-curve-11, fh2-feel-environment-delete-law-only-rooms-door, fh2-content-first-hour-run-over-teach-data
- **Wave:** 4
