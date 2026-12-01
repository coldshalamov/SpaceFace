# FRAME-QA-6 — fresh eyes on the Adventure opening as it plays on today's tree, from launch to the first-haul ambush

Seat: ZCode (GLM 5.3 Flash, has vision: you can open the PNGs). Tonight the owner plays Adventure live after Swarm:
- launch;
- the opening flight to the beacon;
- Helios;
- the dock (fixed today by ADV-BERTH-1);
- the station screens;
- the first job;
- undock;
- the first haul road, where a small Wasp ambush waits (run sheet beat 11).

Your job is to see what an audience would still notice. **No fixes.** The lead routes every finding to a builder.

## Frames already exist. Use them first (no game boot needed)
`.devshots/director/marathon/adv-berth-1/after2/frames/` holds 30 frames captured at about 09:37 today on the current
tree, from the title through loading, flight, docked, the job board, the job accepted, undocked, the first-haul ambush
and after. Read `summary.txt` and `report.json` next to them. Earlier Adventure frames, for comparison:
`.devshots/director/marathon/frame-qa-4/adventure/frames/`, with its report `.devshots/director/marathon/FRAME-QA-4.REPORT.md`.

1. Look at every frame in `after2/frames`. Judge as a first-time viewer watching a big screen.
   - Objects that are invisible, late, pop in, or float unattached.
   - Placeholder-looking shapes: flat untextured slabs or grey boxes. Frame `009-beat-docked.png` shows a big flat
     dark slab at the berth: what is it?
   - Words that are wrong, stale or clipped.
   - HUD clashes.
   - The camera losing the ship.
   - Whether the dock and the ambush read as events.
   - Anything that looks cheap or broken.
2. Compare with FRAME-QA-4's top 10. Mark each `fixed`, `still there` or `not reached`, with a frame path.
3. **Only if** the after2 frames do not show the first-haul ambush clearly (frame 017 is named for it but may show the
   station screen), take ONE capture:
   `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=adventure --minutes=8 --out=.devshots/director/marathon/frame-qa-6/adventure`.
   Wait for it with ONE blocking shell command, so your turn does not end while you wait:
   `until [ -f .devshots/director/marathon/frame-qa-6/adventure/summary.txt ]; do sleep 20; done`.

## Report
Write `.devshots/director/marathon/FRAME-QA-6.REPORT.md` before your turn ends. It holds:
- **The top 12 findings, worst first.** For each:
  - what is wrong, in plain words;
  - the frame paths;
  - where in the code it most likely lives (grep, file:line candidates);
  - one line on the fix.
- The FRAME-QA-4 comparison table.
- **The 8 frames the lead should open first.**

## Rules
- Do not edit code. Write only your report and capture output.
- Never write the word "demo".
