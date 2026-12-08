# D-FH2-B2 — BATCH: first-hour data and copy jobs, one wreck

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md. Do not push. No game boots.

Changes: every job below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; `npm run -s check:sim` stays exact.

Budget: 60 minutes.

The jobs below share no file. Build, refute, fix and check each as the protocol says. A job whose refuter still objects after one fix round is reverted and reported, never retried.

## fh2-content-first-hour-profile-keys-one-owner: profile keys have one owner

Brief: plans/first-hour/briefs/fh2.content-first-hour.profile-keys-one-owner.md
Files: src/data/firstHourProfileKeys.js, src/systems/survivalRecords.js, src/systems/missions.js, test/first-hour-profile-keys.test.mjs
Checks: `node --test test/first-hour-profile-keys.test.mjs`; `npm run check:save-schema` if the schema doc moves; `npm run -s check:sim`
Replays: exact

## fh2-content-first-hour-room-line-variants: Swarm rooms speak varied lines

Brief: plans/first-hour/briefs/fh2.content-first-hour.room-line-variants.md
Files: src/data/swarmCourse.js, test/swarm-course-room-lines.test.mjs
Checks: `node --test test/swarm-course-room-lines.test.mjs`; `npm run -s check:sim`
Replays: exact

## fh2-look-world-arena-rock-themes: arena rock themes by room

Brief: plans/first-hour/briefs/fh2.look-world.arena-rock-themes.md
Files: src/data/swarmArenaLadder.js, src/runtime/representativeCombatActors.js (touch only if a body row must be added), test/arena-rock-themes.test.mjs (new)
Checks: `node --test test/arena-rock-themes.test.mjs`; `npm run -s check:sim`
Replays: exact

## fh2-feel-verbs-wreck-split-chunks: a hull split leaves chunks

Brief: plans/first-hour/briefs/fh2.feel-verbs.wreck-split-chunks.md
Files: src/systems/hullFracture.js, test/wreck-split-event.test.mjs (new)
Checks: `node --test test/wreck-split-event.test.mjs`; `npm run -s check:sim`; if the golden moves, run behaviour-lock privately (--dir=.devshots/lock/D-FH2-B2) and report; copy replays only if `git log -1 -- design/program/engine/replays` has not moved
Replays: move allowed for this one job only (the only replay-moving job in the batch; re-record privately and copy only if `git log -1 -- design/program/engine/replays` has not moved). Every other job here must stay exact.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
Any file not named above. If a named file is dirty with someone else's hunks, edit only your own lines and commit only your own hunks; if you cannot, skip that file and report it.
