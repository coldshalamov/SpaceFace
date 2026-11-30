# VISIBLE-1 — near and solid means drawn, every frame (owner's #1)

Seat: Devin SWE-2.1 Max (devin3). Files: src/render/renderer.js (regions named below; small Edit-tool hunks — another
lane edits 31640–31700 and 34900–34940), src/render/bloom.js (compile guard), src/render/residencyManager.js,
src/render/entityMeshVisibility.js, scripts/probe-owner-baseline.mjs (census fields), plus tests.

## Why
The owner: "we just can't have invisible objects" — widen the loading radius if nothing smarter works. VISIBLE-AUDIT-1
(read its receipt in full: `.devshots/fleet/runs/VISIBLE-AUDIT-1.ember.2026-11-30T13-14-37/RECEIPT.md`) measured per
round-6 fight: 15–18 solids within 600 wu undrawn at the worst sample; ~190 draws refused "program not linked" at the
bloom guard (bloom.js:1951) and ~85 "submit pending" (renderer.js:32399); ~100 draws drawn with a *fallback* (last
proven) material — the fresh-eyes review saw dark glassy see-through rocks, a black blob rock and white untextured
cubes, which is what fallback materials and stand-in geometry look like. The pipeline admission lane exists to make
those gates never fire but loses the race: it warms stock exemplars, not the exact material variant each instance
draws with (instancing × tone × colour space; bloom.js:1836–1855 cache key). ONGLASS-1 (landed before you — read its
receipt) covered the stowaway Wasp.

## Do — the A-list shape: prepare everything a run can show before the veil lifts
1. **Run content manifest.** At the loading shell (renderer.js `_buildRunFlightReserve` ~:26695 /
   `_prepareFlightStockReserve` ~:26785) enumerate everything the run can put on screen — wave plan bodies, stowaways,
   arena geology/props/freight, drops/pickups, wrecks, projectiles and the player — and pre-link every material
   VARIANT those bodies will draw with in presented pose (use the instance's real bound root, not only the stock
   exemplar; `admitSubjectPipelines` ~:13301 returns skipped for Swarm `entity-mesh-mount` at ~:13631–13634 — fix that).
   Arena entry must not force lit-shader recompiles (stage lights: verify the light count is fixed before warm-up).
2. **Never refuse on glass.** With the manifest covering the run, a solid within the contact horizon is drawn: if a
   variant is somehow missing, link it synchronously once and count it (an assertion the gate fails on), rather than
   hiding the body or drawing it with a wrong material. Remove the fallback-material path for authored bodies.
3. **Widen the urgency band**: promote every solid inside max(600 wu, closure speed × 2 s + radius) to the deadline
   lane (residencyManager RESIDENCY_LOOKAHEAD_S, renderer ~:4618, ~:13305) so streaming never lets a near body arrive
   unready.
4. **Say what was invisible.** `updateStreamingCensus` (~:3027) records a capped `solidUndrawn[]` (id, type, def,
   distance, which gate: pipelinesPending / geometryPending / authoredPending / residencyHeld / hidden) and splits
   `submit-pending` into its three causes; the probe copies them into report.json and summary.txt.

## Check (all required)
- `node --test --test-reporter=dot test/render-package-pilots.test.mjs` first and after each change (a watchdog kills
  any node process over 12 GB — a silent death means unbounded allocation; revert that change).
- Focused tests (manifest covers stowaways/drops/projectiles; no fallback material for authored bodies; census list).
- `npm run check:sim` top-level "sha256" equals "baselineSha256".
- `npm run check:backend` ×2 (takes the lock itself; do not wrap): target refusedDraws 0, solidUndrawn600 0,
  programsOnGlass 0, standIns 0, bodiesLate 0; report loading time (veil → control) before/after — a longer load is
  acceptable, a hitching loading movie is not (R25). cbP50 no worse than noise. Open 3 PNGs from frames/ and LOOK:
  every rock textured and solid, no white cubes.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit by exact paths, one commit per step. Save `git diff -- <files>` as VISIBLE-1.patch before any revert.

## Note (2026-11-30 09:30): ONGLASS-1 landed (a88fe75f24)
The three on-glass programs were the parallax layers re-keying their shader when textures arrived (fixed). Wasp stock
now reserves two stowaway seats. ONGLASS-1 found `bodiesLate 2` counts concealed PL-61 riders from spawn while they are
intentionally hidden inside freight — make the late-body census count a rider from its reveal, not its birth (keep it
able to catch a real late body). Other lanes run beside you (UI, gameplay, audits); a gate run that reports exit 2
(machine busy) is retried later, not skipped.
