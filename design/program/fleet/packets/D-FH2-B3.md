# D-FH2-B3 — BATCH: small sim feel jobs, replay-exact

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md. Do not push. No game boots.

Changes: every job below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; `npm run -s check:sim` stays exact.

Budget: 60 minutes.

The jobs below share no file. Build, refute, fix and check each as the protocol says. A job whose refuter still objects after one fix round is reverted and reported, never retried.

## fh2-feel-frame-31-lock-handoff-on-kill: the lock hands off when its target dies

Brief: plans/first-hour/briefs/fh2.feel-frame.31-lock-handoff-on-kill.md
Files: src/combat/targetSelect.js, src/core/coreSystem.js, test/lock-handoff.test.mjs (new)
Checks: `node --test test/lock-handoff.test.mjs test/aim-point.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check`
Replays: exact

## fh2-feel-verbs-rope-live-spring: rope retarget springs live

Brief: plans/first-hour/briefs/fh2.feel-verbs.rope-live-spring.md
Files: src/systems/reactiveMatter.js, src/matter/reactive/liveSession.js, src/combat/attachments.js, src/core/sg02DynamicBodyOwner.js, test/rope-retarget-spring.test.mjs (new), test/tow-keeps-tether.test.mjs
Checks: `node --test test/rope-retarget-spring.test.mjs test/tow-keeps-tether.test.mjs`; `git grep legacy_rope -- src` must be empty; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check`
Replays: exact

## fh2-feel-verbs-hero-beat-world-stop: hero beats stop the world through timeEffects

Brief: plans/first-hour/briefs/fh2.feel-verbs.hero-beat-world-stop.md
Files: src/core/timeEffects.js, src/systems/heroBeat.js (new), src/combat/ploughFlight.js, src/systems/collisionConsequences.js, src/core/registry.js, src/runtime/nodeSystemFactoryTable.js, src/runtime/authoritativeSystemManifest.js, test/hero-beat-event.test.mjs (new)
Checks: `node --test test/hero-beat-event.test.mjs test/shake-admission*.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check`
Replays: move allowed for this one job only (the only replay-moving job in the batch; re-record privately and copy only if `git log -1 -- design/program/engine/replays` has not moved). The other two must stay exact.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
Any file not named above. If a named file is dirty with someone else's hunks, edit only your own lines and commit only your own hunks; if you cannot, skip that file and report it.
