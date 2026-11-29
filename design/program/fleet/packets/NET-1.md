# NET-1 — pin the reference scene and measure each system (doc 23 row R2)

Seat: strong (Claude/Neon). Measurement only: edit scripts/probe-owner-baseline.mjs (re-read before each edit; other
lanes add lines), scripts/probe-frame-cost.mjs, scripts/lib/frameCost*.mjs, new scripts under scripts/. No src/** edits.
Stage only your files by exact path; never add -A/reset/restore/stash/checkout -- ./clean; never `git log -S/-G --all`.
Receipt with raw output. Read design/overhaul/23_BACKEND_PROGRAM.md first.

1. Reference scene: Swarm round 6 Foundry through the start-round seam with a FIXED seed and a stop time that is
   honoured (today `--max-min=4` ran 8 minutes). If the probe cannot pin the seed, add it. Print the ship count beside
   every number.
2. Summary lines added: time-to-control (launch→control, Again→control), peak host commit and renderer working
   set, after-veil work (program links, package decodes, geometry/texture uploads, static-batch builds), kill
   conservation (worker emits = gameplay listeners = explosions painted), mirror age, per-system ms (scopes).
3. The ladder on a HELD reference frame, quiet machine (check free memory and other load first): empty → +backdrop →
   +arena → +player → +enemies → +effects → +HUD; main-thread ms (callback + native) and GPU ms per step. Run it twice;
   the runs must agree within 10%.
4. One command runs it: `npm run ref:scene` (and `ref:ladder`), through the game lock.
Gate: two consecutive runs agree within 10% on every line.
