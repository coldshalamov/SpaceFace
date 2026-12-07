# FH1-REVIEW-SIMWORKER-CRASH — read-only: why the built game's sim worker dies at boot on Linux

Seat: hydrogen (read-only critic).

Changes: nothing. Change no tracked file. Run no build, no game, no tests. Run no git command that writes.
Number: a ranked list of at most 5 suspects, each with its commit, file:line and a one-paragraph mechanism. Name the single most likely one.
Budget: 60 minutes.

## The failure
- Where it happens: on a clean Linux T4 machine, the player build (`node scripts/build-bundle.mjs`, then `node scripts/probe-player-build.mjs --route-only`) at e7e35906537 fails.
- What the player sees:
  - The title screen is up and no door has been chosen yet.
  - About 5 s into boot, the sim worker fires `error` on the Worker object with an empty event: no `.message`, no `.error`. The probe reports `[boot] Error: sim worker error: worker error`.
  - Swarm cannot start.
  - Chrome's own log shows no uncaught exception.
- Which commits pass and fail on the T4:
  - Passes: fbcf7c887 (aa0c8fd1e95 plus one capture-off commit).
  - Fails: f68943496, and every later commit tested.
  - So the cause is in `git log aa0c8fd1e95..f68943496` (29 commits), or it is capture being on by default.
- On the lead's Windows machine:
  - Loaded alone, the built workers/wholeSimBrowserWorker.js links, evaluates and posts {kind:'boot'}.
  - A local full route run at be6a772c (a later commit) passed both doors.

## What to read
- Worker creation and error handling: src/core/simLaneMain.js, createBrowserChannel and onerror, around line 5390.
- The worker program: src/core/wholeSimBrowserWorker.js.
- Retail worker build:
  - src/render/runtimeWorkers.js (RUNTIME_WORKERS, runtimeWorkerUrl);
  - scripts/build-bundle.mjs (buildRetailRuntimeWorkers, validateRetailModuleWorkers);
  - scripts/lib/releasePackaging.mjs.
- Each commit in the window: `git show --stat <sha>`, then the diff of whatever reaches the worker's module graph or its boot messages.

## Questions to answer
1. In Chrome, which failures make a module Worker fire a plain `error` Event with no message? A fetch failure, a parse or link failure, a top-level-await rejection, or an out-of-memory kill. Which of these can happen only on a case-sensitive file system or only in the packaged output?
2. Which commit in the window changes what the worker imports, fetches or dynamically imports, what it is sent at boot (structured-clone payloads, SharedArrayBuffer descriptors), or when the title creates it?
3. Is there a path whose case differs from the tracked file, or a file the packaging prunes but the worker reaches?

## Report
Write the receipt with `Result: DONE`, then the ranked suspects. For each one give: commit, file:line, mechanism, and a one-line confirmation the T4 lane could run in a single boot. Name what you could not determine.
