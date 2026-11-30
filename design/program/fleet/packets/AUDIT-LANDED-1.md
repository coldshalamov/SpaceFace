# AUDIT-LANDED-1 — health of everything that landed since 2026-11-24 (READ-ONLY)

Seat: (retired cursor seat — see CLEANUP-1). READ-ONLY: change no tracked file. Write RECEIPT.md in your run folder. Paste RAW command
output for every check you claim (the director verifies; a claim without output counts as not run).

58 commits landed on master since 2026-11-24 ("Ship Package 1-5", "Ship Workstream 1-6, A-E", INFERENCE
plant waves, doc consolidation). Several agents were involved and none of it was reviewed together.

Do:
1. `npm run check:sim` (paste the tail). `npm run test:fast` (paste the summary and every failing test
   name). If test:fast takes over 15 minutes, stop it and say so.
2. For each "Ship Package"/"Ship Workstream" commit: list what a player should get, then check whether
   it is wired into the ordinary route (find the call site from boot/menu/flight/station into the new
   code). Mark each: WIRED / UNWIRED (built, nothing calls it) / PARTIAL. File:line evidence.
3. Find duplicate systems introduced (two implementations of the same idea), dead flags, and code that
   reads `Math.random()` or wall-clock time inside src/core, src/systems, src/sim, src/ai, src/combat.
4. List any test that was weakened (assertions deleted, thresholds loosened) in those commits.
Report as tables. Max 1200 words.
