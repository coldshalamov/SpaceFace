# LOAD-2 — the title warms what the first Swarm launch needs (title → control as fast as Again)

Seat: DeepSeek (OpenCode Go, max reasoning). You did LOAD-1; read your receipt
`.devshots/fleet/runs/LOAD-1.deepseek.2026-11-30T22-22-01/RECEIPT.md` and SOAK-1's
(`.devshots/fleet/runs/SOAK-1.devin3.2026-11-30T21-12-08/RECEIPT.md`, `soak-after-swarm-fixed/table.md`).

## Why (the measured gap)
- **The first launch is slow.** SOAK-1, in the real app: the title attract played for 20 s, and THEN the first
  title → Swarm launch took **21.1 s** to control.
- **Again is fast.** Each Again took **2.3–3.1 s**.
- **Your LOAD-1 numbers explain it.**
  - Cold, the round-1 stock's 41 bodies cost ~8.2 s of `requestAuthoredUpgrade`: the first body 2.5 s, each later one
    45–250 ms.
  - Again rebuilds the same 41 bodies in **1.47 s**.
  - Rock pools take 6.7–7.6 s.

So almost everything the first launch pays is per-body admission/program preparation that Again already reuses. The
title is on screen long enough to do it.

TITLE-ATTRACT-1 already builds the Foundry hall during the title and hands it to the first Swarm launch (adoption). Its
promise was "the Foundry level, its materials and the round-1 cast are built and compiled while the player sits on the
title". Find out why the cast/stock/rock-pool work does not carry into the launch.

## Do
1. **Measure the gap.** In one lock-wrapped capture, measure title (≥ 20 s dwell) → Swarm round-1 control, and name
   what the launch still pays: stock reserve, rock pools, opening composition, compiles, decode. The probe's
   `analysis.titleWarm`, the reserve `bodyTimings` and the boot timeline you added are the tools.
2. **Do it on the title.** While the title is up, time-sliced, do the same work Again reuses: the round-1 flight reserve
   (stock bodies) and the rock pools, into the caches/pools the launch reads. The launch then adopts them the way Again
   does.
3. **Owner rule R27: never at the cost of smoothness.**
   - The title's frame stays flat while it warms: no frame over ~50 ms during the warm, p95 one display frame.
   - After the veil, nothing is late: `programsAfterVeil 0`, `programsOnGlass 0`, `bodiesLate 0`, `standIns 0`.
4. **Adventure players are not taxed.** New Game / Continue drop the warm work cleanly; memory comes back.

## Target
Title (dwell ≥ 20 s) → Swarm round-1 control **≤ 6 s**. Report the honest number if you land short of that, with what
is left.

## Files
- `src/render/titleAttractStage.js`;
- the run flight reserve owner (`_buildRunFlightReserve` in `src/render/renderer.js`: small Edit-tool hunks only, and
  commit them promptly, because other lanes edit renderer.js tonight);
- the rock pool owner;
- the crucible launch path;
- tests.

Keep out of:
- the hazard/arc-coil files (HAZARD-TOW-1);
- the physics owner and Foundry builders (FLOOR-GRAVITY-1);
- the post-veil hitch work in HITCH-HUNT-2's commits (read them, do not undo them).

## Check (all required)
- **Before/after table** in the receipt:
  - title → round-1 control (warm, dwell 20 s);
  - title frame p95 and max during the warm;
  - title → Adventure control;
  - memory after an Adventure teardown.
- **Lock-wrapped captures.** `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=1 --max-min=4 ...`
  Keep each turn ≤ ~10 min. The lock is shared by five lanes tonight, so WAIT when queued; never exit because it is busy.
- **Tests and checks.**
  - Focused tests for the adoption rule.
  - `npm run check:sim` unchanged.
  - `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- **Commits.** Commit by exact paths (`git commit -m ... -- <paths>`), one commit per step. Never stash, reset, amend or
  rebase.
