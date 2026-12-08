# D-FH2-FIXSOON-B15 — BATCH: an ended Swarm run never comes back as "Resume", and New Game starts with no episode progress

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: gate 25a (.devshots/director/gates/gate25a.md): 0ba3985207d fix-soon, 69374992da9 fix-soon.

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Budget: 60 minutes.

## Job 1 — fix15-swarm-resume-clear: a finished Swarm run is not offered again on the door (riskiest, do first)
Files: src/systems/survivalRecords.js, test/crucible-resume-own-key.test.mjs
- 0ba3985207d gave the Swarm resume its own small save key (sf.save.crucible_resume). On a profile that still has an interrupted run in the old crucible_meta save, the door's read (swarmResumeFor, ~survivalRecords.js:924-936) moves it to the new key from the main thread. The sim worker got its copy of storage at boot and never sees that key, so its clearSwarmResume (~:955) reads undefined and `if (own)` skips writing the cleared marker. If that run then ends before its first round break, the door shows the old "Resume run — Round N" again (first session after the update only).
- Fix: in clearSwarmResume change `if (own) ok = putResumeKey(resumeEnvelope(null), storage) && ok;` to write the cleared marker whenever the key is unknown or set (`if (own !== null)`), so the worker's clear always reaches main-thread storage with a newer timestamp.
- Test: storage holds an old crucible_meta resume; the main thread reads the door (migrates); a worker-side store that never saw the new key runs clearSwarmResume; the door then offers no resume.
Checks: test/crucible-resume-own-key.test.mjs and up to 4 tests that import survivalRecords.js through own-tree; check:sim:quick through game-lock (exact).

## Job 2 — fix15-newgame-episodes: New Game clears episode progress
Files: src/systems/missionStoryOps.js, the test that holds 'a New Game starts the mission bag with the first-hour defaults' (`git grep -l "first-hour defaults" -- test`)
- applyFirstHourDefaults keeps every entry of an open-map default, so missions.newGame() on a live bag keeps any `episodes` progress (probe: seeded {'yard-raid-round': {clearedAt: 12}}, newGame({campaign: false}), entry still there). Nothing writes episodes yet, but the episode runner will.
- Add `delete state.missions.episodes;` beside the other deletes just above ~missionStoryOps.js:2981.
- In the New Game test, seed `state.missions.episodes = { x: {} }` before calling newGame so its "no episode progress leaks" message is really exercised.
Checks: that test and up to 4 tests that import missionStoryOps.js through own-tree; check:sim:quick through game-lock (exact).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside each job's files.
