# 28 — Performance targets of record

The one table every other doc points to. Today: the owner's fixed 30 fps preset and
the pinned gate budgets in [backend-budgets.json](backend-budgets.json) enforced by
`scripts/check-backend.mjs` (`npm run check:backend`). Later: a 60 fps preset, only
after main-thread work fits (see [23](23_BACKEND_PROGRAM.md) W2). Owner rules S1/S3
(standing, [26](26_OWNER_DIRECTIONS_LEDGER.md)): no hitches, nothing moving at
different speeds, no runtime adaptive quality — one preset, made to run correctly.

## Today: fixed 30 fps preset (owner's machine)

- Preset: Auto on the integrated GPU = a fixed **30 fps** frame cap for the whole
  session (`AUTO_PRESENT_LOW_CAP`, `src/render/adaptiveQuality.js`), render scale
  1.0, never reduced in play (`dynResMin` = 1). The four runtime governors and the
  hitch ladder are deleted (NO-WHIPSAW-1, `bae7769a2d`); `frameCapSeen` must be one
  value per run.
- Machine of record: Intel Core Ultra 7 155U, integrated graphics, quiet machine
  (other-load fraction ≤ 0.25; a busy capture is not scored).
- Reference scene: Swarm round 6, arena `helios_core`, fixed input tape, sim
  seconds 10–120, 16–26 ships in window (~21 pinned).
- Command: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=4 --pin-reference --out=<dir>`
- Gate: `npm run check:backend` (replays the capture line by line against the
  budgets file); `npm run check:backend -- --capture=<dir>` scores an existing
  capture; `--ratchet` tightens budgets on a clean pass. Budgets only tighten here.

| Line | Budget (worse = fail, plus tolerance) | What it guards |
|---|---|---|
| fps | ≥ 27.1 (−10%) | clean-frame rate at the 30 cap |
| frame p95 | ≤ 50.3 ms (+10%) | p95 frame time (quantised on the 50 ms display quantum at the cap) |
| frames > 100 ms | ≤ 1.19/min (+50%, +1) | the owner's 1–4 s hitches, per minute of flight |
| callback p50 | ≤ 22.2 ms (+15%) | main-thread frame-callback cost |
| world-clock spread | = 0 (exact) | one world clock — nothing at a different speed |
| world pace | ≥ 0.97 (−2%) | the world keeps up with wall time (no battle slowdown) |
| mirror age p95 | −29.6 ms (±30 ms) | drawn world vs newest world (pull-model reply transport) |
| worker step p99 (worst window) | ≤ 29.1 ms (+25%) | sim step under fight load |
| memory peak (all processes) | ≤ 5,475 MB (+8%) | paging under host pressure |
| programs after veil | ≤ 1 (+2) | shader builds after the loading veil lifts |
| programs on glass | = 0 (exact) | nothing compiles on screen |
| late bodies | ≤ 2 (+25%, +3) | ships whose real hull arrives late |
| stand-ins on screen | ≤ 0 (+1) | visible placeholder bodies |
| frame cap seen | one value per run | the cap never changes during play |
| min render scale | = 1.0 (exact) | the picture is never drawn reduced on this preset |
| page errors | = 0 (exact) | — |
| kill→explosion latency p95 | ≤ 0 (+17 ms) | world time from kill to explosion |
| kill→explosion wall latency p95 | ≤ 30 ms (+50%, +20) | wall time from kill to explosion |

Budgets are pinned from the three quiet pinned captures in the budgets file
(`setFrom`: gatepin-quiet-3/4/5, commit `0db5461353`); ship-count variance is
controlled by pinning the reference scene (R2). A line loosens only by hand edit
with the reason in the commit message.

## Later: 60 fps preset (not yet)

Per [23](23_BACKEND_PROGRAM.md) W2, once main-thread work is ≤ ~8 ms and the GPU
fits (may need a cheaper post or ~0.55 scale on the integrated GPU): decide once,
by measurement, then record the new preset here and re-pin the budgets. Until then
the 30 fps preset and the table above are the targets; do not quote any other
frame-rate target as current.
