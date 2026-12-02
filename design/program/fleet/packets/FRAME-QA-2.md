# FRAME-QA-2 — fresh eyes again: did tonight's fixes land on screen, and what is still wrong

Seat: ZCode (GLM 5.3 Flash, max effort, with vision). **Report only: change no game code.** Append findings to the
report AS YOU GO, so a usage stop mid-task loses nothing and a restart continues.

## Why
FRAME-QA-1 (your report, `.devshots/director/marathon/FRAME-QA-1.REPORT.md`) found 52 defects. Builders are fixing them
tonight:
- VISUAL-DEFECTS-1: see-through ship, magenta blob, white/gold masses, slack tether.
- UI-DECLUTTER-1: toasts, labels, garbled headline, dock dim, ticker.
- TEXTURE-LATE-1: textures arriving late.

The owner plays live tomorrow evening.

## Do
1. **Look at the newest frames.** Find capture frames modified AFTER 2026-12-01 00:30 ET (newest runs under
   `.devshots/fleet/runs/*/` and `.devshots/director/marathon/*/`). Open at least 40, spread across Swarm in the Foundry
   and the Adventure opening.
2. **Re-check the top 10.** For each of FRAME-QA-1's top-10 defects, say "gone" (with the frame that shows it fixed),
   "still there" (frame), or "not covered by any new frame".
3. **Log new defects** in the same row format.
4. **Write** `.devshots/director/marathon/FRAME-QA-2.REPORT.md`: the top-10 status table first, then new rows, then a
   ranked top 10 of what is still wrong.

## Rules
- Edit, stage or commit nothing except your report.
- Never run the game.
- Never write the word "demo".


## Continuation (2026-12-01T03:26:17.815Z)
A previous attempt on this seat was cut by a usage limit before it wrote its receipt. Read `git log --oneline -15` and `git diff` for its committed and uncommitted work, keep what is correct, and finish the packet.
