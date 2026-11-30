# CLEANUP-1 — a repo a new agent can understand in one read (plan 25 section I)

Seat: Ember (muse — fast, file:line everywhere; this is reading and deleting, not 3D). Files: docs (design/overhaul/**,
docs/ORIENTATION.md, docs/MODULE_MAP.md, build_map.md, retired notes at the repo root), and DEAD code only where proven
dead (no caller, not reachable from any entry, tests updated). NOT live gameplay/render code that other lanes edit
(src/render/renderer.js, src/render/vfx.js, src/systems/swarmArena.js, src/systems/survivalArena.js, src/render/arenaSets/**).

## Why
Owner (2026-11-30, standing rule S9 in design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md): steady cleanup so agents stop
getting confused — "recognize when we have 5 systems where 1 would do". Agents keep reading stale documents as orders
and rebuilding things that exist. Plan 25 section I lists the work.

## Do (plan 25 I1–I7)
1. I1 One open-work list: doc 24 + build_map.md + plan 25 + ledger 26. Retire to git history (delete with a one-line
   pointer in design/overhaul/README.md) docs 12/13/15/16, NOW.md, HANDOFF_PERF_SESSION.md, *_GOAL.txt,
   FINISH_THE_GAME.md and any other root-level note that opens a work queue; correct stale "landed/open" claims.
2. I2 Make doc 23's status column true (R5, R6, R10, R11, R20, R8-UI landed; BIND-3 landed) — check each against git.
3. I3 One performance-target table of record (today: fixed 30 fps preset + the pinned gate budgets in
   scripts/check-backend*.mjs; later 60 fps). Other docs point to it.
4. I4 Adaptive pace: the owner forbids runtime adaptation — delete the dormant adaptive-pace code (combatPace.js pace
   path, audio pace mix) if it is truly unreachable, with its docs; keep tests green (rewrite tests that pin the old rule).
5. I5 Dead code: worker-picture leftovers (wholeSimBrowserWorker.js:2627, partsLibrary.js:9607/9612/9704,
   assetLoader.js:550 — line numbers drift; find them), npuLiveLab.js; remove "grok" from packets and docs as a seat.
6. I6 Write the duplicate-system map (design/overhaul/27_DUPLICATE_SYSTEMS.md): asset readiness (~8 modules), ship stock
   warm-up (3), shader warm-up (3), batching (4), sim→picture feeds (6), effects (vfx.js + 44 files) — for each: the
   modules, which one should own the idea, what moving callers would take. A map, not a refactor.
7. I7 Refresh docs/ORIENTATION.md and docs/MODULE_MAP.md so a new agent finds the owner of any system in one read
   (include the rulings 00, plan 25, ledger 26, the fleet packets folder, the gates and how to run them).

## Check (all required)
- `npm run check:src-syntax` and `npm run check:src-imports` OK; `npm run check:sim` equal.
- For every deleted code file: proof it was unreachable (no importer; grep shown in the receipt) and the focused tests
  that touched it pass or were rewritten. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`
  18/18 after code deletions.
- Commit by exact paths, one commit per item.
