# FRAME-QA-5 — fresh eyes on Swarm rounds 1-5 as they play on today's tree

Seat: ZCode (GLM 5.3 Flash, has vision; you can open the PNGs). Swarm's first rounds are the hook of tonight's live show.
Many fixes landed today:
- the round-five boss now leaves the gate;
- the last stragglers come to you;
- the Swarm words are fixed;
- a HUD hitch is fixed;
- tumble and recovery presentation is fixed;
- the fire statuses were merged.

Your job is to see what an audience would still notice. **No fixes.** The lead routes every finding to a builder.

## Do
1. One capture through the lock (one turn only):
   `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=5 --max-min=12 --out=.devshots/director/marathon/frame-qa-5/swarm`
   - If it ends with "Host pressure", wait 5 minutes and run it again.
   - If `--rounds=5` is refused, read the probe's usage line and use the closest equivalent.
2. **Look at the frames:** every frame up to 150, then every second one. Judge as a first-time viewer watching a big
   screen.
   - Objects that are invisible, late, pop in, or vanish and come back. The owner sees ships vanish, "especially when
     it uses some kind of vfx".
   - Effects that hide the fight. A previous pass noted that the cyan Line sheet covers the target.
   - Words that are wrong, repeated, clipped, or from the other mode.
   - HUD pieces colliding with each other or with the action.
   - The camera losing the action.
   - The boss: does it arrive, read as a boss, fight, and die well?
   - Anything that looks cheap or broken.
3. **Compare with the previous fresh-eyes pass,** `.devshots/director/marathon/SWARM-15-LOOK-1.REPORT.md` (12 findings).
   Mark each of its findings `fixed`, `still there` or `not reached`, with a frame path.

## Report
Write `.devshots/director/marathon/FRAME-QA-5.REPORT.md`, holding:
- **The top 12 new findings, worst first.** For each:
  - what is wrong, in plain words;
  - the frame paths (first and last frame it shows);
  - how often it happens;
  - where in the code it most likely lives: grep for the words, the entity kind or the effect name, and give
    file:line candidates;
  - one line on the fix you would make.
- The SWARM-15-LOOK-1 comparison table.
- **The 8 frames the lead should open first.**

## Rules
- Do not edit code. You may write only your report and your capture output.
- Never write the word "demo".

## Continue (lead, 2026-12-01 10:10)
Your first run started the capture and then ended its turn while waiting, so no report was written. **Do NOT start a new
capture.** The capture that run started (pid 30864) is still running.
1. Wait for it with ONE blocking shell command, so your turn does not end while you wait:
   `until [ -f .devshots/director/marathon/frame-qa-5/swarm/summary.txt ]; do sleep 20; done; ls .devshots/director/marathon/frame-qa-5/swarm/frames | wc -l`
   If after 20 minutes there is still no `summary.txt`, use whatever frames exist under that folder.
2. Then do step 2 onward: look at the frames and write the report. Write the report file before your turn ends.
