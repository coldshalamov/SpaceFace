# D-FH2-SEAT-16 — BATCH: losing the Tethys capsule-run heist posts one cheaper recovery job on the board instead of nothing

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (1 job; write the receipt at minute 0 and update the row as the job lands; commit the job the moment its checks pass; after minute 25 start no refuter or fix round). Do not push. No game boots.
Checklist row: plan job fh2-converge-heist-recovery-on (plans/first-hour/briefs/fh2.converge.heist-recovery-on.md).

Changes: one job below, built by a subagent, refuted by a fresh one, and committed with its [fh2:fh2-converge-heist-recovery-on] tag.
Number: the job is LANDED or REVERTED with the refuter's reason; the named tests pass at HEAD plus the job through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb. If the hash moves, the cause is the flip reaching a recorded replay: report the new hash in the receipt, do not re-record replays (the lead does).

Budget: 35 minutes.

Not in this packet: fh2-content-first-hour-adventure-missing-three-delete. It lands together with the five-beats job (deleting the rail alone leaves the first Adventure hour with no teaching) and moves the adv-* replays, so the lead handles that pair.

## Job 1 — fh2-converge-heist-recovery-on: failing the Tethys heist offers one half-stake retry
Files: src/data/heistMission.js, test/pq019c-heist-tuning.test.mjs, test/pq019c-heist-mission.test.mjs, test/pq019c-heist-routes.test.mjs
(Note: test/pq019c-heist-mission.test.mjs is CRLF; keep it CRLF. Run `file` on each before and after.)

Design call (made, do not reopen): the recovery policy is authored per-offer data. The standing Tethys heist now ships with recovery ON. A recovery offer never spawns another recovery. The Breakaway heist keeps recovery OFF.

Change, with today's anchors (re-find with `git grep -n recoveryEnabled -- src`):
- src/data/heistMission.js:216 `recoveryEnabled: false,` in PQ019C_HEIST_TUNING becomes `recoveryEnabled: true,`.
- Replace the comment above it (:211-215, "Authored recovery policy. DEFAULT OFF ... shipping it off is the authored choice.") with: "Authored recovery policy. ON: losing the run posts one reduced-stake retry (recoveryPayoutCr), never a second; a recovery offer carries false (see buildHeistOffer)."
- Leave :283 (`isRecovery ? false : PQ019C_HEIST_TUNING.recoveryEnabled`) as is. Leave :366 and :493 (Breakaway, stays false) as is. src/systems/missions.js:2267 and src/missions/heistMissionRuntime.js:140/:1329 already read the per-offer value; no change.
- Fix the stale comment in src/systems/missionBoardOps.js:~686 only if you are told it is yours: it says "Default policy is OFF ... normally does nothing at all". It is not in this job's files. Do not edit it; list it in the receipt as a follow-up.
- Keep `PQ019C_HEIST_TUNING.recoveryEnabled` as data (offers read it at :283 and the runtime reads it at :140/:1329). In the receipt say: "flag kept, still read by buildHeistOffer and heistMissionRuntime".

Tests:
- test/pq019c-heist-tuning.test.mjs:~167: rename 'the authored recovery policy ships off' to 'failing the first heist offers one reduced recovery' and assert `PQ019C_HEIST_TUNING.recoveryEnabled === true` with message "failing the first heist offers one reduced recovery; the Breakaway slice keeps none". Also assert `BREAKAWAY_HEIST_TUNING.recoveryEnabled === false` if that export is reachable from this test (`git grep -n "export.*BREAKAWAY_HEIST_TUNING" -- src`); if it is not exported, skip that assertion.
- test/pq019c-heist-routes.test.mjs:~301: the line `assert.equal(PQ019C_HEIST_TUNING.recoveryEnabled, false);` and its comment "Default authored policy is OFF" belong to a test that expects exactly one standing heist row after a fail. Re-read that test: if the failed run is attempt 0 on the default offer it now posts a recovery, so change the expectations to the new rule (the standing row is replaced by one recovery row, heistAttempt 1, reward_cr === recoveryPayoutCr) and say so in the assertion message. If the failure is on a recovery offer, the row count stays as is and only the false assertion and comment change.
- test/pq019c-heist-mission.test.mjs: add one test after the existing tests, in the file's own harness (its `boot`-style helper; see `stepToLaunch` at ~:177): "failing the heist yields exactly one recovery offer; failing that offer yields none". Use the default `buildHeistOffer({ epoch: 0 })` WITHOUT setting `offer.params.recoveryEnabled`, accept it, step to launch, kill the capsule (`capsule.hull = 0; capsule.alive = false;`), step 6, assert the outcome 'payload_destroyed' and that the board has exactly one row of PQ019C_HEIST_TYPE with `heistAttempt === 1` and `reward_cr === PQ019C_HEIST_TUNING.recoveryPayoutCr`. Then accept that row (set `params.launchWindowS = 1` first), repeat the kill, and assert the board has no heist row with `heistAttempt > 0` (the recovery's recoveryAllowed is false). Copy the exact call pattern from the routes test at ~:305-350 ('with recovery enabled a destroyed run posts one half-stake retry...').
- Any other heist test that fails a default offer and pinned "no recovery" will now go red. Run the wider set below, fix each to the new rule in the same commit, and name each in the receipt.

Checks (all through `node scripts/test-kit/own-tree.mjs --own=src/data/heistMission.js,test/pq019c-heist-tuning.test.mjs,test/pq019c-heist-mission.test.mjs,test/pq019c-heist-routes.test.mjs --`):
- `node --test test/pq019c-heist-tuning.test.mjs test/pq019c-heist-mission.test.mjs test/pq019c-heist-routes.test.mjs test/pq019c-heist-save-reload.test.mjs test/pq019c-heist-cues.test.mjs test/pq019c-heist-receiver-refusal.test.mjs test/pq019-surface-heist-manifest.test.mjs test/mission-voice-467.test.mjs`
- `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` (exact hash above).
Docs/leftovers: `git grep -n "recoveryEnabled" -- src test` for any other reader that assumes OFF; do not edit scripts/probe-pq019-surface-heist.mjs (it passes recoveryEnabled explicitly) or design docs; list them in the receipt.
Commit: `git commit -m "Failing the Tethys capsule-run heist now posts one half-stake recovery job [fh2:fh2-converge-heist-recovery-on]" -- <the job's files>`.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`). Never edit design/program/engine/replays.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, src/systems/missionBoardOps.js, src/missions/heistMissionRuntime.js, src/systems/missions.js, and anything outside the job's files.
