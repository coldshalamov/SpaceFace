# FRAME-QA-3 — Swarm combat, re-checked: are tonight's fixes on screen?

Seat: ZCode (GLM 5.3 Flash, max effort, with vision). **Report only: change no game code.** Append to the report AS YOU
GO. Your CLI waits for usage resets and continues.

## Why
FRAME-QA-2 (`.devshots/director/marathon/FRAME-QA-2.REPORT.md`) could not re-check 7 of FRAME-QA-1's top-10 defects,
because Swarm launches were broken in the shared tree from ~00:33. SWARM-LAUNCH-1 (Gemini Neon) is fixing that. The
owner plays Swarm live this evening.

## Do
1. **Wait for a working launch.** Check whether a Swarm capture newer than the SWARM-LAUNCH-1 fix reached round-1 control.
   - Read `.devshots/director/marathon/SWARM-LAUNCH-1.RECEIPT.md` and look for Swarm capture folders with `t0…` combat
     frames, not just loading frames.
   - If none exists yet, run ONE yourself through the lock:
     `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=3 --max-min=8 --out=.devshots/director/marathon/frame-qa-3/swarm`.
     Wait for your turn; the lock queue is long.
   - If the launch still fails, write that at the top of the report, with the frame, and stop.
2. **Re-check the seven Swarm-scene defects** from FRAME-QA-1's top 10: toast pile-ups in combat, the magenta/pink blob,
   big white untextured masses, reflective gold boxes, stacked labels, the slack tether while latched, and the blown-out
   wall. For each, give the status gone / still there / not covered, with the frame.
3. **Also look for new defects** in Swarm combat: anything a developer watching would notice. Same row format.
4. **Write** `.devshots/director/marathon/FRAME-QA-3.REPORT.md`: the status table first, then new rows, then a ranked top
   10.

## Rules
- Edit, stage or commit nothing except your report.
- The only game run allowed is the single capture in step 1.
- Never write the word "demo".
