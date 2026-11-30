# ONGLASS-1 — the stowaway Wasp must not compile shaders after the loading veil

Seat: Devin SWE-2.1 Max (devin3). Run alone on the machine (the lead queues it when no other lane runs).
Files: wherever the cause is — likely src/render/renderer.js flight-stock reserve (`_buildRunFlightReserve`,
`_prepareFlightStockReserve`), the opening/round program prewarm, and the PL-61 stowaway admission path
(`pl61Stowaway`, `ridingContainerId`, `DirectAuthoredAdmission`). Small Edit-tool hunks; plus a focused test.

## Why
The pinned gate (`npm run check:backend`, round 6, 21 ships) on 2026-11-30 07:17 (commit 778ec44c16, quiet machine)
failed one row: **programsOnGlass 3** — three `physical,STANDARD,uv` programs (unnamed material) compiled in one
11.7 ms pass ~15 s into the fight, a visible hitch. The repeat run at 07:21 passed (0 on glass) but still created
**1 program after the veil while live**. Both runs show the same two late ships: stowaway Wasps riding cargo
containers (`late id 241 ship_wasp never drew`, `late id 103 ship_wasp 3.3–5.4 s`, keys
`defId,pl61Stowaway,ridingContainerId,nonHostile,...`, name `ship_wasp_DirectAuthoredAdmission_Author`). Stowaways
are not in the round's ship roster, so the flight-stock reserve (POPIN-4) does not build them, and their programs
compile live. Captures: `.devshots/perf/check-backend-20261130-071724/` and `...-072144/` (report.json `final.onGlass`,
`analysis.programs`, summary.txt `late` lines).

## Do
1. Prove which materials those late programs belong to (add a temporary diagnostic that logs material name, owning
   entity id/defId and program cache key when a program is created after the veil; remove it before committing).
2. If it is the stowaway Wasp (or its container), make the round's stock/prewarm include every body the round can
   field, stowaways included — the same reserve path the roster uses, not a second system. If the stowaway should
   be the already-built Wasp stock, route it there. If it is something else, fix that owner.
3. A focused test: a round whose plan includes a stowaway prepares its body (and programs) before the round starts.

## Check (all required)
- `npm run check:backend` (takes the game lock itself — do not wrap) THREE times: programsOnGlass 0 and
  programs afterVeil 0 every run; bodiesLate not worse; report cbP50.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- `npm run check:sim`: top-level "sha256" equals "baselineSha256".
Receipt: the program owners you found, the fix, the three gate runs. Save `git diff -- <your files>` as ONGLASS-1.patch
in the run folder before reverting for any reason.
