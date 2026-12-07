# NEON-BRIEF-LOAD-SESSION — build brief for the one LoadSession

Seat: Gemini Neon, the lead's architecture peer.

Changes: the plan job `render-frame.load-session` gets a build brief a builder can follow without re-deciding anything.
Number: briefs ready for the RENDER load chain 0 → 1 (it is the container the next five RENDER jobs fill: swarm-load, adventure-opening-load, residency-plan-core, program-cache, precompile-stubs-delete).
Budget: 50 minutes.

## What to read
- The job: `plans/first-hour/jobs-v2.json`, id `render-frame.load-session`. Its intent is the design call: new `src/render/loadSession.js`, one object holding every per-load flag, promise, wallet and census the renderer keeps today, dropped whole at mode change; delete the hand reset in renderer.js and the fields it zeroed; every reader gets the session through one accessor; one deadline and one cancellation token per load; no timeout may release half-loaded state; behaviour identical in this job.
- Invariants: `design/program/engine/INVARIANTS.md` (I18 readiness, anything on loading, liveness and starvation).
- In flight right now: the startup-ceilings builder is deleting the startup caps, failsafes and fail-open timers in `src/render/pipelineReadiness.js`, `src/render/renderer.js`, `src/ui/loadingPresenter.js`, `src/main.js` (brief `plans/first-hour/briefs/render-frame.startup-ceilings-delete.md`; one `loadStallWatch`, 90 s no-progress -> error screen, never releases). Read its commits (`git log --oneline -30`, `git show --stat`) and its working-tree diff (`git diff --stat -- src/render src/ui/loadingPresenter.js src/main.js`): the LoadSession must absorb what that job leaves (the stall watch belongs to the session), not re-add a timer. Cite renderer.js lines by symbol, since the file is moving under that builder.
- Also read `plans/first-hour/briefs/render-frame.jump-sector-load.md` (it calls `loader.loadSector(destination)`) and `render-frame.asset-index-build.md`: say how the session owns a sector load's cancellation when a jump is cancelled.
- The brief shape: `plans/first-hour/briefs/render-frame.startup-ceilings-delete.md` and `audio-save.save-autosave-constants.md`.

## What to write
Exactly one file: `plans/first-hour/briefs/render-frame.load-session.md`, under 16 KB. Header line (lane RENDER, stage, first hour, P1, hours, movesSim no). Sections: QUESTIONS FOR THE LEAD (only if HEAD makes part of the intent impossible; write the rest on a stated default); what the player gets; what exists today with file:line (list EVERY per-load field the hand reset zeroes, by name, with its writers and readers counted by `git grep -n`); the design call (as above: the session's shape as a table of fields grouped by owner; the one accessor; deadline and cancellation token; what "dropped whole at mode change" means for in-flight promises); files owned and not to touch; steps that each land with the game working; traps (CRLF renderer.js of ~41k lines: edit with a node script that keeps \r\n; the startup builder's live edits; worker messages that capture a field by reference); tests to add and pinned tests to rewrite (`git grep` every deleted field name in test/ and scripts/); checks (watchdog tests at most 8 files per call, node --check, check:sim exact); Done means with numbers (fields moved, hand-reset lines deleted, readers moved).

## Rules
Edit no tracked file other than the one brief. Read-only on source. No boots, browsers or captures. Never `grep -r` from the repo root; never `git log -S/-G/--all`.

## Report
Done or not done; the brief path and size; any part of the design call you changed after reading HEAD, and why.
