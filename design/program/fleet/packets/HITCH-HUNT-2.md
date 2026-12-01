# HITCH-HUNT-2 — two measured hitches: the 253 ms apply ring and the long frame after every Swarm veil

Seat: Opus investigator/fixer (Claude subagent). Rulings R25/R27 and ledger S1: no hitches.

## Hitch 1: a 253 ms main-thread apply ring
The first quiet-machine gate since CLOCK-2 (`.devshots/perf/check-backend-20261130-191029/report.json`, `slowApplies`)
recorded one ring with these top entries:
- `ship:statsChanged` x80, worst 253.7 ms;
- `ship:cargoCapChanged` x80;
- `ship:slotsChanged` x80;
- `credits:changed` x36;
- `economy:chargeCredits` x35.

**Find the moment.** The capture starts at round 6 on the launch seam (`crucibleLaunch.requestCrucibleRun`). Find out
whether this burst is that seam replaying rounds 1–5, or whether a real player moment applies a burst like it: run
start, Again, a level-up pick, a shop/forge purchase, the round-5 boss reward.

**Fix it on the real route.** If any ordinary moment does this, it is a hitch a player feels. Fix it the way a shipped
game would:
- coalesce to one apply per frame;
- write on change;
- have the HUD/station rebuild once, not 80 times.

**If it is seam-only, prove it.** Show it with a real-route capture (Swarm through the door), and tell the lead whether
the seam should coalesce too, so the gate stops carrying it.

## Hitch 2: one very long frame after every Swarm veil
SOAK-1 (`.devshots/fleet/runs/SOAK-1.devin3.2026-11-30T21-12-08/soak-after-swarm-fixed/report.json`, notes) recorded
"1 very long frame(s) in first post-veil window" on EVERY Swarm control:
- the first launch;
- Again 1–5.

That is the first thing a player feels after the loading picture lifts.
- Name the owner of that frame: long-task attribution, render split, the slow-apply ring, a compile, a GC, the first
  HUD build.
- Fix it so the veil lifts onto a smooth frame: prepare before the veil, time-slice, warm.
- Never lower quality at runtime (owner rule).

## Files
Whatever owns each hitch, plus tests.

Keep out of:
- the hazard/arc-coil files (HAZARD-TOW-1 is building `src/systems/hazardTotems.js` and friends);
- the physics owner and Foundry builders (FLOOR-GRAVITY-1);
- Adventure smoothness (ADV-SMOOTH-1).

In `src/render/renderer.js`, only small Edit-tool hunks.

## Check (all required)
- **Before/after numbers in the receipt.**
  - Hitch 1: the slow-apply ring's worst ms.
  - Hitch 2: the first post-veil frame.
  - Captures go through the lock. A Swarm capture: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=2 --max-min=6 --out=<run>/x`;
    for Again, reuse SOAK-1's soak script if one exists under `scripts/`.
- **Focused tests** for each fix.
- **Sim and playable.** `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- **Lock and commits.**
  - The lock is shared (ADV-SMOOTH-1, PLAYER-BUILD-1, LOAD-1, HAZARD-TOW-1): keep each turn ≤ ~10 min and wait your turn.
  - Commit by exact paths, one per cause; never stash, reset, amend or rebase.
- **Receipt:** `.devshots/director/marathon/HITCH-HUNT-2.RECEIPT.md`.
