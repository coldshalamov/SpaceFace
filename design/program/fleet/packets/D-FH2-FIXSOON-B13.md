# D-FH2-FIXSOON-B13 — BATCH: a big hull breaking apart is heard, and the decoy and jettison teaching hints name a real key again

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass). Do not push. No game boots.
Checklist row: receipt review of D-FH2-B2 (12-08 09:45): bc94110fd9b emits 'wreck:split' with nothing subscribed; TEACH-11 and TEACH-13 red at HEAD.

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) is unchanged by this batch (compare against a pure-HEAD run taken at the start, since the golden may be re-recorded by another job today).

Budget: 60 minutes.

## Job 1 — fix13-wreck-split-voice: the player hears a medium or larger hull break apart (riskiest, do first)
Files: the audio module that owns feel cues for kills (start at src/audio/feelVerbCues.js; confirm with `git grep -n "hull:fractured\|wreck:" -- src/audio`), the sim-to-main event surface file only if the event does not already cross the worker boundary, test/wreck-split-voice.test.mjs (new)
- bc94110fd9b ("A medium or larger hull kill names its split once for the sound layer") emits `wreck:split` at src/systems/hullFracture.js:617 with `{ pos: {x, z}, massClass, pieces }`, once per victim, only for non-light hulls. Nothing subscribes, so the player hears nothing new.
- Subscribe the audio layer to it and play one heavy structural break cue at `pos`, scaled by `massClass` (medium below heavy below capital) and lightly by `pieces`. Use an existing recipe for a hull break or heavy impact (read the recipe table; add no new sample file). It must not double the existing kill or rupture sound: if a hull-kill cue already plays at the same instant, this cue is the low tearing layer under it, not a second explosion.
- The emit runs in the simulation (worker). Check that `wreck:split` reaches the main-thread audio: `node scripts/lib/eventSurfaceCensus.mjs` and the sim-to-main forwarding list. If it does not cross, add it the way neighbouring sim events are forwarded and regenerate the surface file with the census script.
- New test, end to end: an in-process sim fractures a medium hull (build the payload exactly as hullFracture.js emits it; never a hand-made shape), and the audio subscriber admits one cue at that position; a light hull admits none; the same victim never admits twice.
- Never edit src/systems/hullFracture.js, src/audio/audioSystem.js or src/audio/combatVerbCues.js (another batch owns them).
Checks: the new test, test/wreck-split-event.test.mjs and up to 4 audio tests that import the module you changed, through own-tree; check:sim:quick through game-lock.

## Job 2 — fix13-teach-bindings: the decoy and jettison hints name the key the player really has
Files: test/inf-oct17-teach-11.test.mjs, test/inf-oct17-teach-13.test.mjs, and only if a binding was lost, the one src file that defines the default binding profile (src/ui/bindings.js or src/onboarding/verbSpeech.js)
- At HEAD, TEACH-13 fails at test/inf-oct17-teach-13.test.mjs:101 ("this profile has a countermeasure binding") and TEACH-11 fails on the jettison key cases: 7 of 13 cases red across teach-11/12/13.
- Find why: `git log -6 --format='%h %ad %s' -- src/ui/bindings.js src/onboarding/verbSpeech.js` (never -S, -G or --all). Either the default profile lost its countermeasure and jettison bindings, or they were renamed or moved on purpose.
- If a player can no longer fire decoys or jettison cargo from the default keyboard, controller or touch profile, that is a regression: restore the binding in src (10 lines or fewer) and keep the tests as they are.
- If the binding was renamed or moved on purpose, rewrite the tests to today's names and name the commit in the message. Never weaken an assertion: the hint must still name the bound key once.
Checks: test/inf-oct17-teach-11.test.mjs, test/inf-oct17-teach-12.test.mjs, test/inf-oct17-teach-13.test.mjs, plus up to 4 tests that import the src file you changed, through own-tree; check:sim:quick through game-lock if src changed.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/, src/core/ (except the event-surface file Job 1 may regenerate), src/audio/audioSystem.js, src/audio/combatVerbCues.js, src/ui/swarmTeaching.js, and anything outside each job's files.
