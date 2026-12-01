# FRAME-QA-4 — the Adventure opening, live: close every "pending live capture" row

Seat: ZCode (GLM 5.3 Flash, vision). **Report only: change no game code.** Append to the report as you go.

FRAME-QA-3 (`.devshots/director/marathon/FRAME-QA-3.REPORT.md`) could not get a live Adventure capture. About 20 rows
are still "pending live capture". The owner shows the harbour, the latch lesson, the first job and the first-haul
ambush live tonight (run sheet beats 10-12).

## Do
1. Run ONE capture, at the lead's priority (the lead grants it):
   `SF_LOCK_URGENT=1 node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=adventure
   --minutes=6 --out=.devshots/director/marathon/frame-qa-4/adventure`
   - If it ends with "Host pressure", wait 5 minutes and run it once more.
2. Open the frames. Give every FRAME-QA-3 pending row a status:
   - GONE;
   - STILL THERE (with the frame);
   - NOT REACHED.
3. Look at the first-haul ambush and the jump with the same eye. Add new rows for anything a developer in the audience
   would notice.
4. Write `.devshots/director/marathon/FRAME-QA-4.REPORT.md`:
   - the status table;
   - new rows;
   - a top 10 ranked by how much each would hurt the show.

## Rules
- Edit, stage or commit nothing except your report.
- The capture above is the only game run.
- Never write the word "demo".
