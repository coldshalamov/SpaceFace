# HOLD-FIX-1 — the "round waits for its ship models" hold can never stall or drop (REVIEW-NIGHT-1 findings 2–4)

Seat: DeepSeek (OpenCode, max reasoning). Files: src/render/renderer.js (small Edit-tool hunks around
`_setFoundryWaveStockHold`, `_warmFoundryNextWave`, the between-round prep), src/systems/survivalRun.js
(`_onWaveStockHold`, `_waveStockHeld`), and tests. Other workers edit other regions of renderer.js/partsLibrary.js.

## Why
POPIN-4 (0d04a12ec9) holds a Swarm round in wave_intro until its ship stock is built, via `run:waveStockHold`. Your own
review (`.devshots/fleet/runs/REVIEW-NIGHT-1.deepseek.2026-11-30T10-30-21//RECEIPT.md`, findings 2, 3, 4 — read them) found three ways it fails:
- F2: a same-wave re-plan replaces a pending prep; the new prep's hold is de-duped away, the old prep's finally releases
  the only hold → the wave starts while stock is still cooking (ships late / stand-ins).
- F3: the between-round prep has no wall deadline; a hung admission keeps the sim in wave_intro for the full 120 s
  ceiling, and `_foundryShipStockBuilding()` suppresses the residency poll and cache sweep meanwhile.
- F4: a late `held: true` for an older wave downgrades the sim's held wave → the current wave is released unheld.

## Do
- Owner/generation per prep: only the prep that armed a hold may release it (owner token or refcount in the event);
  replacing a pending same-wave prep hands the hold to the new prep.
- A wall deadline for the between-round prep (the `_buildRunFlightReserve` / `flightStockReserveBudgetMs` pattern);
  on timeout, release the hold with a diagnostic and let the residency poll resume. Nothing reacts to frame time.
- The sim ignores `held: true` for a wave older than `run.wave` or than the currently held wave.
- Deterministic tests for each of the three scenarios (fixtures, not source regexes).

## Check (all required)
- Focused tests incl. test/popin-4-flight-stock-invariants.test.mjs and your new ones.
- `npm run check:sim`: top-level "sha256" equals "baselineSha256" (4dac41d0…38cc). The hold is Swarm-only and the
  replay must not move.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- `npm run check:backend` (takes the game lock itself — do not wrap; pinned capture): bodies late / standIns no worse.
