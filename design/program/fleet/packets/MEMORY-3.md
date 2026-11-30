# MEMORY-3 — re-land MEMORY-2's safe memory savings without breaking New Game

Seat: Devin SWE-2.1 Max (devin3). Files: src/render/assetLoader.js, src/render/glbPrepass.js,
src/render/packageCpuDetach.js, src/render/bloom.js (detach/readiness helpers only), vendor/three.module.js (only
SpaceFace-indexed patches; keep the header index current), and tests. Not: renderer.js, partsLibrary.js (LOAD-TIME-1).

## Why
MEMORY-2 (eae3a7f74a) cut memory (gate capture peak 4.9 GB vs 5.2–5.8) but was reverted in 90bf393e96 because one
part broke New Game: "canonical vertex programs" made plain / instanced / instance-colour / vertex-colour draws share
one program that declares every attribute, which pushed `SF_ActionPrimitiveMatter` over the vertex-attribute limit
("Opening shader failed to link (SF_ActionPrimitiveMatter): Too many attributes (iBehavior)"). The round-6 Swarm gate
never compiles that material; the Adventure opening does.

## Do
1. Re-land from `git show eae3a7f74a` the parts that do not change shader attributes: idle GLB/KTX2/render-package
   decode workers retire; byte-identical built-in shader sources dedupe before GL shader creation; static compressed
   array textures and detached CPU payloads get ownership/rehydration coverage (and their tests).
2. Only if it can be made safe: canonical programs merged ONLY when the merged program's attribute count stays within
   `gl.getParameter(gl.MAX_VERTEX_ATTRIBS)` minus a margin, else keep the separate program. Prove with a test that
   compiles the heaviest-attribute materials (SF_ActionPrimitiveMatter and others with custom attributes).
3. Measure memory with `node scripts/fleet/game-lock.mjs run -- node scripts/probe-memory-census.mjs` before/after.

## Check (all required)
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` passes ALL checks (18/18 on
  4cec48b59b) — this is the check MEMORY-2 skipped.
- `npm run check:backend` (takes the game lock itself — do not wrap): memory line drops; others no worse than the
  2026-11-30 02:06 run (`.devshots/perf/check-backend-20261130-020559`; note ship count varies 29–53 per run and every
  cost line scales with it — compare like with like and report ships).
- `npm run check:sim`: top-level "sha256" equals "baselineSha256".
- Open 3 capture PNGs and look.
