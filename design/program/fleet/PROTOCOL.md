# Packet workers

You were launched with one packet from `design/program/fleet/packets/`. Root `AGENTS.md` has the rules; where an older packet asks for more checking,
waiting or approval than that page does, that page wins.

- Finish the packet and wire it into the ordinary game. New systems are declared in `src/sim/schedule.js`. An event that crosses between the main
  thread and the simulation goes through `src/core/mainToSimEventSurface.js` (regenerate with
  `node scripts/lib/eventSurfaceCensus.mjs --forward-set`). Something meant to be seen needs the renderer or UI that draws it.
- A new event or flag needs something that consumes it, and a test that fires it from the real emitter.
- Keep line endings: many files are CRLF, and `git diff --stat` should show only the lines you meant to change.
- In a packet with several jobs, commit each job as it finishes, with `[fh2:<id>]` at the end of the subject. Jobs that share no files can go to
  parallel subagents.
- Packets need `Changes:`, `Number:` and `Budget:` lines, or `scripts/fleet/run.mjs` refuses to launch them.

## The receipt

Write it to the path in your prompt, even if you failed. Keep it short.

```
# Receipt <PACKET-ID>
Result: DONE | PARTIAL | FAILED
Commit: <hash or "none">
## What the player now sees or feels
## Files changed
## Tests run and what they showed
## What is left or unseen
```
