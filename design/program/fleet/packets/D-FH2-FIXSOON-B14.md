# D-FH2-FIXSOON-B14 — BATCH: Tab after a kill hand-off moves on, and the replay hash leaves out only the keys named save-only

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: gate 25a (.devshots/director/gates/gate25a.md): 4d6b31cfe40 fix-soon, 3ffc2ba9ebd fix-soon and nits.

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Budget: 60 minutes.

## Job 1 — fix14-tab-after-handoff: the first Tab after a kill hand-off picks the next hostile (riskiest, do first)
Files: src/combat/targetSelect.js, the test that pins the kill hand-off (`git grep -l "hand-off\|handoff" -- test | grep -i -E "lock|target"`; extend it, or add test/tab-after-handoff.test.mjs)
- 4d6b31cfe40 made the kill hand-off and a cycle-less Tab both pick the hostile nearest the pointer. With the pointer unmoved, the first Tab after a hand-off re-picks the ship already locked: the press does nothing visible (scratch run with four hostiles: handed=11, firstTab=11, secondTab=13).
- In applyEdge (~targetSelect.js:271): when no cycle was live and the pick's id equals state.player.targetId, call selectNext once more with the pick's cycle so the press moves on to the next hostile. A cold Tab with nothing locked keeps today's nearest-the-pointer pick.
- Test: four hostiles, pointer still; kill the locked one; the hand-off locks A; the next Tab locks B (not A); a cold Tab with no lock still picks the nearest.
Checks: the hand-off test, test/tab-target*.test.mjs (at most 5) through own-tree; check:sim:quick through game-lock (exact).

## Job 2 — fix14-snapshot-explicit: the replay hash leaves out only keys named save-only
Files: src/core/simSnapshot.js, src/data/firstHourProfileKeys.js, test/sim-snapshot-economy-history.test.mjs
- 3ffc2ba9ebd builds the replay-hash exclusion from every profile-keys row whose store is 'mission_save' (simSnapshot.js:12-14). A future row a sim system writes during play would silently drop out of the hash and hide nondeterminism.
- Add an explicit `saveOnly: true` flag to the 'episodes' row in firstHourProfileKeys.js and build the exclusion from that flag only. Move snapshotMissions above the price-history doc comment (~simSnapshot.js:261-272) so that comment sits on snapshotEconomy again.
- Test: a state with missions {nextId: 2, episodes: {x: {clearedAt: 1}}}: snapshotSimState(state).missions has no 'episodes' key but keeps nextId, and changing episodes leaves the canonical hash unchanged; a mission_save row without saveOnly stays in the hash.
Checks: test/sim-snapshot-economy-history.test.mjs, test/first-hour-profile-keys.test.mjs through own-tree; check:sim:quick through game-lock (exact).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays (a sim fixer owns them now), and anything outside each job's files.
