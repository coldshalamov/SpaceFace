# D-WASTE-22-B — BATCH: two more factions' announcements that nothing reads are gone from the game's event traffic, with the same play and the same saves

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register findings #55 (780 emitted event names have no consumer) in design/program/waste/README.md and D1 in design/program/waste/21-dead-unwired.md; #35 (plants:* constants) is not in these packets, see the drop note.

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Budget: 60 minutes.

## Job 1 — waste-vael-dead-emits: Vael stops announcing 34 events that no screen, sound or system listens to (riskiest, do first)
Files: src/systems/faction_vael.js, test/faction-vael-expansion.test.mjs, test/log-502.test.mjs, test/weight-vael-524.test.mjs, test/cam-adv-opening-1.test.mjs, test/entity-query-systems.test.mjs, test/pq-146-03-stunt-callout.test.mjs, test/zc-exp-12-log-narration.test.mjs, test/arena-faction-activity.test.mjs
- Today: `src/systems/faction_vael.js` has 41 `this.bus.emit('vael:...')` calls. Report (design/program/waste/21-dead-unwired.md D1) counted the dead ones; 34 dead names at HEAD;
- Keep (they have a production subscriber): `vael:lienClamped`, `vael:lienCut`, `vael:lienPaid`, `vael:lienThrown`, `vael:patrolHail`. Re-run the census to confirm and to catch any other kept name.
- Change: delete each dead emit statement in `src/systems/faction_vael.js` (grep `emit('vael:` for the anchors) and clean up what only it used.
- Tests: the listeners are in test/faction-vael-expansion.test.mjs, test/log-502.test.mjs, test/weight-vael-524.test.mjs, test/cam-adv-opening-1.test.mjs, test/entity-query-systems.test.mjs, test/pq-146-03-stunt-callout.test.mjs, test/zc-exp-12-log-narration.test.mjs and test/arena-faction-activity.test.mjs (line 131 listens to `vael:overrideThrust`; this job owns that file, the verge job must not edit it); apply the Tests rule below.
Checks: the listed tests through own-tree (those that still exist); check:sim:quick through game-lock (exact)

## Job 2 — waste-verge-dead-emits: Verge stops announcing about 28 events that no screen, sound or system listens to
Files: src/systems/faction_verge.js, test/faction-verge-expansion.test.mjs, test/fb-story-choices-as-facts.test.mjs, test/rc-discovery-shown-468-4242.test.mjs, test/weight-verge-529.test.mjs
- Today: `src/systems/faction_verge.js` has 37 `this.bus.emit('verge:...')` calls. Report (design/program/waste/21-dead-unwired.md D1) counted the dead ones; 29 dead names at HEAD;
- Keep (they have a production subscriber): `verge:checkpointCleared`, `verge:lawWoke`, `verge:massWeighed`, `verge:revocation` and `verge:permitLapsed` (kept only because of the other job's test file). Re-run the census to confirm and to catch any other kept name.
- Change: delete each dead emit statement in `src/systems/faction_verge.js` (grep `emit('verge:` for the anchors) and clean up what only it used.
- Tests: the listeners are in test/faction-verge-expansion.test.mjs, test/fb-story-choices-as-facts.test.mjs, test/rc-discovery-shown-468-4242.test.mjs and test/weight-verge-529.test.mjs. test/arena-faction-activity.test.mjs (line 269 listens to `verge:permitLapsed`) belongs to the other job, so KEEP the `verge:permitLapsed` emit and say so in the receipt; apply the Tests rule below.
Checks: those four tests and up to 4 tests that import faction_verge.js through own-tree; check:sim:quick through game-lock (exact)

## Rules both jobs carry (the owner's design call, already made)
- Delete every `this.bus.emit('<family>:<name>', ...)` whose name has no production subscriber, and nothing else. A production subscriber is any hit for the quoted name outside the emitting file in `src` or `scripts` (bus `.on`, audio cue tables such as src/audio/combatVerbCues.js, special500 `receipt` triggers in src/data, bandRadio.js, forward lists in src/core/mainToSimEventSurface.js or src/runtime). Keep every such name. The faction file's own `bus.on(...)` list is also a subscriber.
- Census first, per family, in one pass (never a loop of `git grep` per name; it takes minutes): `git grep -ho "'<family>:[A-Za-z0-9_]*'" -- src scripts ':!src/systems/<emitting file>' | sort | uniq -c` lists every name that is kept; every other emitted name in the file is dead. Write the kept list in the receipt.
- An emit that a save, replay digest or trace records stays: `src/core/eventTrace.js` DEFAULT_TRACE_EVENTS holds no faction name today (checked); re-check it and `scripts/engine/behaviour-lock.mjs` for the family prefix before deleting.
- Delete only the emit statement. If its payload expression calls a function that changes state, or computes a value later read, keep that call or value as a plain statement/local so simulation results stay identical (`npm run -s check:sim:quick` must print the golden hash above). Drop any local variable, helper or constant that the deleted emit alone used; if a `_EVENT`-style constant or a payload helper becomes unused, delete it too. Do not touch toast, comms:log, economy:*, faction:repDelta or other emits to live names.
- Tests: a test that only listens to a dead emit is rewritten to assert the state field the emit announced (the receipt on `state.<owner>`, the ledger row, the toast), or deleted when the assertion is only that the event fired. Never leave a test waiting on a removed event. Keep the test files' other cases.
- Leftovers: `git grep -n "<family>:" -- src test scripts docs` for every deleted name; remove comments, docs lines and the 'event surface' lists that still name it.
- Do not edit a test file that another job in this packet lists.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside each job's files.
