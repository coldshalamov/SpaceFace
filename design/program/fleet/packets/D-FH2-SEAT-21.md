# D-FH2-SEAT-21 — BATCH: a mass kill stops allocating a 300-sample replay per kill, and the Run Over replay and black box still show the killing blow

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (1 job; write the receipt at minute 0 and update the row as the job lands; commit the job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: plan jobs fh2-engine-sim-07 (plans/first-hour/briefs/fh2.engine-sim.07-kill-replay-lazy-tail.md; plan of record .devshots/director/pipeline/fh2-jobs.json; depends on fh2-feel-verbs-again-instant, which is already at HEAD as 0bbad4f74ed).

Changes: one job below, built by a subagent, refuted by a fresh one, and committed with its [fh2:fh2-engine-sim-07] tag.
Number: the job LANDED or REVERTED with the refuter's reason; its named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb (this job changes no simulation result: a moved hash is a bug in the job).

Budget: 60 minutes.

## Job 1 — fh2-engine-sim-07: a kill keeps a cheap typed copy of the replay tail, and the 300-object list is built once, when the result or the black box is read
Files: src/systems/killReplay.js, src/systems/survivalResults.js, test/kill-replay-lazy-tail.test.mjs (new)

The waste today: every player kill runs `_onEntityKilled` -> `captureKillReplay(state, victim)`, which pushes one ring sample and then `samplesFromRing()` allocates a fresh array of up to CAP = 300 objects `{x,z,bx,bz}` (killReplay.js `samplesFromRing`, `captureKillReplay`). Only the last kill's record is ever read: `_lastKillReplay` at publish (survivalResults.js `result.killReplay = this._lastKillReplay ? {...}` near line 1370), and the death path builds a second copy for the black box (`killReplay: thinBlackBoxTape(captureKillReplay(this.state, player), 2)` near line 1103). Re-find every anchor with `git grep -n "captureKillReplay\|_lastKillReplay" -- src` first; line numbers move.

Shared-file warning: src/systems/survivalResults.js is dirty right now with another agent's hunks (a `liveSurvivalRun` import move and a deleted `bestMomentFor`). Run `git diff --quiet -- src/systems/survivalResults.js`; it will not be clean, so commit this job's survivalResults hunks with `scripts/fleet/own-commit.sh` (PROTOCOL.md rule 2) and touch only the three places named below. src/systems/killReplay.js is clean at the time of writing; check again. Both files are LF (`file <path>` before and after).

The change (keep the ring and the shape of the published record identical; the ring is the live source for the share-code and unique-wreck black boxes, so delete nothing from it):

1. killReplay.js, near the top beside `ring`: add two reusable tail buffers and a build counter.
   ```js
   const tailBuffers = [new Float32Array(CAP * 4), new Float32Array(CAP * 4)];
   let tailFlip = 0;
   let tailBuilds = 0;
   /** Test hook: how many sample-object lists have been built since the module loaded. */
   export function killReplayBuildCount() { return tailBuilds; }
   ```
2. killReplay.js: add `snapshotRingTail(into)` that copies the ring in oldest-to-newest order (same `start = ring.count < CAP ? 0 : ring.head` walk as `samplesFromRing`) into the Float32Array as x, z, bx, bz per sample, and returns the count. No object allocation. Keep `samplesFromRing()` as the one object builder, and have it bump `tailBuilds`; add `samplesFromTail(buf, count)` that builds the same `{x,z,bx,bz}` objects from a snapshot (also bumps `tailBuilds`). Values are Float32 in the ring already, so reading them back from a Float32Array is bit-identical to today.
3. killReplay.js: add `captureKillTail(state, victim)`, the kill-time call. It does exactly what `captureKillReplay` does up to the `pushSample` of the death sample (same seed, tick, player, radius logic), then, instead of `samplesFromRing()`, flips `tailFlip` (`tailFlip ^= 1`), calls `snapshotRingTail(tailBuffers[tailFlip])`, and returns `null` when the count is 0, else a lazy record:
   `{ seed, tick, durationS: KILL_REPLAY_S, hullLength: radius, skipped: false, lazyTail: { buf, count }, samples: null, body: { x, z, bx, bz } }` where `body` is read from the last snapshot sample (one small object, the only per-kill object besides the record). Two alternating buffers are enough because only the last kill is ever read.
4. killReplay.js: add `readKillReplay(record)`, the one place the list is built. If `record.samples` is null it sets `record.samples = samplesFromTail(record.lazyTail.buf, record.lazyTail.count)` and `record.body = record.samples[record.samples.length - 1]`, drops `lazyTail`, and returns the record; if `samples` is already built it returns the record untouched (so a second read builds nothing). A record with no `lazyTail` (made by `captureKillReplay`) is returned as is.
5. killReplay.js: keep `captureKillReplay` exported and unchanged in output (it is the eager path: the death black box and `test/wave-b9-kill-replay.test.mjs` use it). Change `replaySampleAt(record, t)` to call `readKillReplay(record)` first so a lazy record reads correctly; for a built record it behaves as today.
6. survivalResults.js `_onEntityKilled`: change `this._lastKillReplay = captureKillReplay(this.state, victim);` to `captureKillTail(...)`. Import `captureKillTail` and `readKillReplay` beside the existing `captureKillReplay` import (line ~22).
7. survivalResults.js publish (`result.killReplay = this._lastKillReplay ? {...} : null`): call `const replay = readKillReplay(this._lastKillReplay)` first and spread `replay` (same fields, `body: { ...replay.body }`, `seed` override as today). Drop `lazyTail` from the published record (it is already deleted by `readKillReplay`).
8. survivalResults.js death path (`_onPlayerDeath`, the `killReplay: thinBlackBoxTape(captureKillReplay(this.state, player), 2)` line): leave as is. It is one eager build on the death tick, not per kill.
9. Leftovers grep after the edit: `git grep -n "_lastKillReplay\|captureKillReplay\|captureKillTail\|readKillReplay" -- src test` and confirm no other reader of `_lastKillReplay` or of `record.samples` on a kill-time record exists (src/ui/screens/crucible.js only mentions `result.killReplay` in comments; `killReplayActions` and `skipKillReplay` run on the published result, which is already built).

Test (new, test/kill-replay-lazy-tail.test.mjs; model it on test/wave-b9-kill-replay.test.mjs for the ring and state helpers and on test/r2-air-01.test.mjs for driving survivalResults through a sim bus):
- Byte-identical: fill the ring with 400 `noteKillReplaySample` calls of a seeded path; build `eager = captureKillReplay(state, victim)` after `resetKillReplay` and refilling the same path, and `lazy = readKillReplay(captureKillTail(state, victim))` the same way; `assert.deepEqual(lazy.samples, eager.samples)`, and deepEqual on `body`, `seed`, `tick`, `hullLength`, `durationS`.
- No per-kill objects: record `killReplayBuildCount()`, call `captureKillTail` 100 times (a ring step between each), assert the count did not move; then `readKillReplay` on the last one moves it by exactly 1, and a second `readKillReplay` on the same record moves it by 0.
- Alternating buffers: two kills in a row, read the first one before the second capture and the second after; each reads its own path (the older record read after two more captures is allowed to be stale, so do not assert on it).
- Publish path: with a sim that runs survivalResults (as r2-air-01 does), emit a player kill then `run` end, read `lastResult().killReplay.samples` and compare its last sample to the victim position; `killReplayBuildCount()` rose by 1 across the whole round, not by one per kill. Also run the r2-air-01 death case unchanged: its `tape.samples.length === 21` assertion must still hold.
Also extend test/killcam-tape.test.mjs only if it fails; otherwise leave it.

Checks:
- `node scripts/test-kit/own-tree.mjs --own=src/systems/killReplay.js,src/systems/survivalResults.js,test/kill-replay-lazy-tail.test.mjs -- node --test test/kill-replay-lazy-tail.test.mjs test/killcam-tape.test.mjs test/wave-b9-kill-replay.test.mjs test/r2-air-01.test.mjs`
- `node scripts/test-kit/own-tree.mjs --own=src/systems/killReplay.js,src/systems/survivalResults.js,test/kill-replay-lazy-tail.test.mjs -- node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.
- Also run through own-tree: `node --test test/fb-one-kill-recorder.test.mjs test/crucible-results.test.mjs`.
- Commit: `git commit -m "A kill keeps a cheap typed copy of the replay tail and builds the sample list once when it is read [fh2:fh2-engine-sim-07]" -- src/systems/killReplay.js test/kill-replay-lazy-tail.test.mjs` for the clean files, and `scripts/fleet/own-commit.sh` for the survivalResults.js hunks.

Rules for the job: a delete greps for leftovers (imports, tests, docs that name it); the build counter is a test-only hook with the new test as its consumer; a test that pins old behaviour is updated in the same commit; never `git add` a path that is not the job's; never edit design/program/engine/replays.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside the job's files.
