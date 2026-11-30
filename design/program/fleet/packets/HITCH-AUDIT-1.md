# HITCH-AUDIT-1 — what is in the long frames? (READ-ONLY investigation)

Seat: Ember (muse). READ-ONLY: change no tracked file, commit nothing, do not start the game. Receipt only, with
file:line evidence.

## Why
The owner's #1 complaint is hitching. The pinned gate (`npm run check:backend`, round-6 Swarm, 21 ships, quiet
machine) still shows, per ~100 s fight: ~11–14 % of presented frames over 50 ms (the game runs a fixed 30 fps preset,
so >33.3 ms is a missed slot), 0–2 frames per minute over 100 ms, and short freeze episodes (100–260 ms). Callback
median ~21–24 ms of a 33 ms slot. Captures: `.devshots/perf/check-backend-20261130-071724/`,
`...-072144/`, `...-075253/`, `...-075906/` (summary.txt, report.json, raw.ndjson, hitch-*.json frameTruth with
long tasks). The deep profile notes in design/overhaul/23_BACKEND_PROGRAM.md ("Lead revision", "Scout verdicts")
list known costs.

## Do
1. From the captures, characterise the long frames: callback vs render vs ui ms, GC, long tasks, worker step time,
   what was happening (spawns, kills, explosions, wave start, admission bursts, residency uploads). Use every
   field the probes record; say which fields are missing to attribute the rest.
2. Map the per-frame main-thread work in code (src/core/presentationRunner.js frame, src/render/renderer.js
   render/update, HUD/UI update): list the top 15 per-frame costs you can identify by reading — things done every
   frame for unchanged data, per-frame allocations in hot paths, scene walks, DOM reads/writes, duplicated work
   between two systems. file:line for each, with an estimate of cost class (O(entities), O(scene nodes), DOM).
3. Bursty work that lands inside a presented frame (compiles, uploads, admission, pool rebuilds, effect spawns,
   save/serialize, GC-heavy allocations at kill/explosion time): file:line and the trigger.
4. Rank fixes by ms saved per frame (or hitches removed) ÷ risk. For each: the seam, what a current A-list engine
   does instead (time-slicing, job batching, flat arrays, dirty flags, event-driven updates), and how to verify it
   on the gate.

## Receipt
Findings with file:line and confidence; then the ranked fix list (top 10). No finding without file:line.
