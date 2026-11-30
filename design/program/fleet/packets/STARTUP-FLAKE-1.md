# STARTUP-FLAKE-1 — New Game always starts

Seat: Devin SWE-2.1 Max (devin3). Files: wherever the cause is (likely src/render/openingGpuAdmission.js,
src/render/partsLibrary.js opening publish/touch, src/render/bloom.js exact program selection, src/main.js load
finalizer), plus a test. Small Edit-tool hunks in renderer.js/partsLibrary.js (other workers edit other regions).

## Why
About one New Game in five fails to start: `GameStartReadinessError: Required authored publish touch failed:
no-selected-color-draw` (src/render/partsLibrary.js `touchAuthoredExactTarget` throws when the opening's required
touch result is skipped; the reason comes from src/render/openingGpuAdmission.js ~1212: every drawable subject was
excluded from the exact colour draw). Seen on unmodified master by three lanes on 2026-11-30 (CONTINUE-HULL-1,
ROUTE-RESIDUE-1/2): 1 failure in ~5 `check-game-playable` runs. A player who hits it sees "SpaceFace could not finish
starting". This is a release blocker.

## Do
1. Reproduce: run `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` repeatedly (it takes
   ~3–5 min) and capture the failing run's console; add temporary diagnostics that print, for the failing touch, which
   root, which subjects, and why each leaf was excluded (not visible? not in the selected pass? program not linked?
   instanced proxy with count 0? an opening body that was claimed by flight stock?). Remove the diagnostics before
   committing.
2. Fix the cause. The opening must either draw its required bodies deterministically or not require a body that
   cannot be drawn yet — never fail the whole game start on a race. No timeouts-as-fix, no retry loops that hide it.
3. A focused test that reproduces the race deterministically (fixture) and passes with the fix.

## Check (all required)
- `check-game-playable` 18/18 on FIVE consecutive runs.
- `npm run check:sim`: top-level "sha256" equals "baselineSha256".
- `npm run check:backend` (takes the game lock itself — do not wrap): no worse (another lane is pinning the reference
  scene; report what it measured).
Receipt: the cause (file:line and the race), the fix, the 5 runs.
