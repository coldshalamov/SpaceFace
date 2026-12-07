# NEON-BRIEF-ADV-EARLY — build brief for the first Adventure sim slice

Seat: Gemini Neon, the lead's architecture peer.

Changes: the plan's new job `engine.adventure-sim-early` gets a build brief a builder can follow without re-deciding anything.
Number: briefs ready for the Adventure P2 chain 0 → 1.
Budget: 40 minutes.

## What to read
- Your own design: `.devshots/codex/deep-review/design/neon-adv-sim.md` (section 4 item 1, parts b, c, d, e).
- The job: `.devshots/codex/deep-review/plan/jobs-v2.json`, id `engine.adventure-sim-early` (its intent is the lead's split; the closing gate `engine.adventure-sim-budget` keeps part a and the <= 8 ms number).
- The brief shape: `.devshots/codex/deep-review/plan/first-hour/gameplay.del-feel-zombie.md` and `audio-save.save-del-prime.md`.
- Note: `ea2a47f7177` (12-04) already made plant activation lists per sector; check what is left of part (c) on HEAD before planning it.

## What to write
Exactly one file: `.devshots/codex/deep-review/plan/first-hour/engine.adventure-sim-early.md`, under 12 KB. Header line (lane SIM, stage 1, first hour, P2, ~5 h, movesSim yes: the golden is re-recorded in the change). Sections: what the player gets; what exists today with file:line (verify every citation on HEAD with `git grep -n`); the design call (parts b, c, d, e as made, no new engine structure, no strides or caches on the old activity runtime, no hand-annotating plants); files owned and files not to touch; steps; traps (determinism: every cadence keyed to `state.simTime`/tick and entity id, never wall time or Math.random; saves keep loading; the projectile broadphase still sees moved dressing); tests to add and pinned tests to rewrite; checks (watchdog tests, node --check, check:sim re-record said in the commit, behaviour-lock run by the lead); "Done means" with the bench numbers (syncStatic < 20 calls per 3600 ticks, plants <= 0.20 ms mean, titles p95 <= 0.50 ms, deterministic hash on two runs, mean reported).

## Rules
Edit no tracked file. Read-only on source. No boots, browsers or captures. You may run `node scripts/bench-sim-fight.mjs --scene=adventure --profile` once to confirm the current rows. Never `grep -r` from the repo root; never `git log -S/-G/--all`.

## Report
Done or not done; the brief path and size; any part of the design you changed after reading HEAD, and why.
