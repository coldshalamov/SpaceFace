# RED-TESTS-1 — no known-red tests in the first-hour area before the freeze

Seat: DeepSeek (OpenCode Go, max reasoning). Files: the failing tests below and, only where a failure is a REAL bug,
the game code that causes it (small, focused fixes). Never weaken a test to pass; rewrite a test only when it pins a
rule the game deliberately changed (say which commit changed the rule in the test's message).

## Why
Plan 25 J1 freezes a commit tomorrow afternoon (2026-12-01) for the owner's live show; every lane today reported some
tests as "already failing, not mine". A freeze with known-red tests hides real regressions. Each must end as: fixed
(real bug), rewritten (stale rule, with the changing commit named), or explicitly deleted (pins wording/process — AGENTS.md
allows deleting those).

## The list (from today's receipts; re-run each first — some may already be green)
- test/station-contracts-readiness-parity.test.mjs — "station dossier and live accept preflight share the one-load
  free-hold gate" (fixture with free slots expects a refusal).
- test/rc-458*.test.mjs (two Adventure onboarding cases) and test/swarm-preaction-damage-admission.test.mjs "rebound
  charge input latches admission before its one-shot action is consumed".
- test/crucible-hud.test.mjs "wave plan projection preserves the live Swarm quota…" (roster weight 7).
- test/gold-453-cabinet.test.mjs "attract tape is a quantized production recording…" (recording stale; regenerate it
  if the recorder script exists and the game changed on purpose).
- test/swarm-circuit-journey.test.mjs ~:1324 (circuit choice button title).
- test/pq-204-advanced-perf.test.mjs (two sleeping-island physics assertions).
- the hitstun-curve collision/monotonicity clauses (find the file: grep "hitstun" test/).
- test/loop-orchestration-perf.test.mjs:80 registry regex; test/perf-counters.test.mjs:1145 performance.memory read.
- run-wave-last-stand-commit ×2, combat-ai-intentional-movement ×2.
- the Swarm "Everything Must Go" forge-price test; test/fix-r2b-warm-cargo-board.test.mjs and
  test/sfq-m03-warm-cargo.test.mjs ("Handling limit 18" vs "Knock it harder than 18").
- the two Pilot Tree data/copy expectations in test/ovh-01a-pilot-tree.test.mjs / test/sfq-b055-kill-reward-cause.test.mjs.

## Check
- Each file green (or deleted with the reason). `npm run check:sim` unchanged unless a real sim bug fix moves it (then
  re-record with the reason). `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18 if any
  game code changed. Receipt: a table — test, cause, action (fixed / rewritten + commit / deleted + reason).
- Commit by exact paths, one commit per cause.
