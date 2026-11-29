# INVEST-REPLY-GAP-1 — are gameplay facts late, and does the ship ignore held thrust?

Seat: Devin SWE-2.1. Investigation first, then the smallest fix if a real bug is proven. Commit fixes
alone (stage only your own hunks). RECEIPT.md with RAW numbers. Game boots ONLY via
`node scripts/fleet/game-lock.mjs run -- <command>`. Use and extend scripts/probe-owner-baseline.mjs.

The owner's #1 historical bug was a world freeze (memory: worker ACK/backpressure protocol; fixed
2026-11-21 with a shared latest-wins pose buffer). The 2026-11-28 baseline
(.devshots/director/polish/baseline/README.md) saw NO multi-second pose freeze, but two readings resemble it:

1. `msSinceLastAppliedReply` (read from the sim lane in the probe, scripts/probe-owner-baseline.mjs ~230)
   showed p50 30 ms, p99 1.3 s, max 32.7 s in Swarm (27 samples > 5 s) and 7.9 s in Adventure, while sim
   time advanced normally and presented pose age stayed < 260 ms.
   a) Code: find where this counter is defined/updated (src/core/simLaneMain.js and the worker
      src/core/wholeSimBrowserWorker.js): what does a "reply" carry (journal rows, kills, XP, receipts,
      UI events?), when does the worker post one, and does an empty/quiet tick post one?
   b) Live: in a Swarm Foundry run (invulnerable probe pilot), log for every kill: the sim tick of the kill
      and the wall time the main thread shows it (kill-feed row / XP / combat:kill handler). Report the
      latency distribution (p50/p95/max). If p95 > 250 ms, that is a real bug: find why (journal apply
      budget, ack window, reply folding) and fix it without bringing back any stop-and-wait.
2. Ship at 0 m/s with W held: in the baseline the ship sat at speed 0 with thrust held from ~1,600 s in
   Swarm round 10 and from ~200-370 s in Adventure. Reproduce with the probe and, at those moments, log:
   the game's own input state (is thrust/forward intent true in state.input / the flight command sent to the
   worker?), any attached Line / Pin / tow / drill / dock / station capture, the flight mode, and the
   authoritative ship velocity in the worker. Conclude: dropped input (a real bug: fix it), or a legitimate
   hold (tether to a heavy body, docking capture, etc.: then say what the player sees and whether the
   game tells them why they cannot move).
Finish with a plain verdict per item: BENIGN (why) or BUG (fixed in <hash>, with before/after numbers).
