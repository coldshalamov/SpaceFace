# FRAME-QA-1 — fresh eyes on tonight's frames: list every visual defect a player would notice

Seat: ZCode (GLM 5.3 Flash, max effort, with vision). **Report only: change no game code.** You may run out of usage
mid-task. Write findings to the report AS YOU GO (append after every few frames), so a restart continues where you
stopped.

## Why
The owner plays SpaceFace live in front of developers on 2026-12-01 evening. Tonight's builders capture hundreds of
frames, and nobody looks at most of them. The owner noticed, from watching those test runs, that "some objects [are] a
sort of reflective gold and then blip in the textures". That is exactly the kind of defect only a fresh pair of eyes on
the frames catches.

## Do
1. **Find the newest capture frames**, modified in the last ~12 hours:
   `.devshots/fleet/runs/*/` (folders named `after`, `before`, `probe`, `coil`, `look*`, with `frames/` or `*.png`),
   `.devshots/director/marathon/` (`floor-gravity/`, foundry looks), and `.devshots/perf/check-backend-*/`.
   - Prefer Swarm in Madame Kiln's Foundry and the Adventure opening (harbour, first flight).
   - Open at least 40 frames, spread across different runs and moments.
2. **For each defect**, write one row in `.devshots/director/marathon/FRAME-QA-1.REPORT.md`:
   - the frame path;
   - what is wrong, in plain words;
   - how bad, on a 1–3 scale (3 = a developer watching would notice at once);
   - the likely kind: texture late / gold untextured material, object popping in, missing object, clipping or
     interpenetration, z-fighting / stripes, lighting too dark or blown out, UI text overlapping or unreadable, wrong
     scale, something floating, an effect stuck on screen.
3. **End with the top 10 defects ranked by severity**, and the counts by kind.

## Rules
- Do not edit, stage or commit anything except your report file. Never run the game (no lock needed); only read images
  and files.
- Never write the word "demo".
- If you are unsure whether something is a defect, list it as "unsure" with the reason. A real defect missed is worse
  than an extra row.
