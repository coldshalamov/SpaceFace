# fh2-look-screens-objective-say-once: Adventure says its opening instruction once

- **Player gets:** In the Adventure opening the same instruction never shows on the objective line and again on the tutorial caption; the objective stays and the repeat steps aside.
- **Feel / skill / environment:** Feel: quiet, one instruction at a time. Skill: you are never told what you already read. Environment: the playfield stays clear.
- **Design call:** Dossier 05 weak item 5 and the checklist line "each instruction on one surface". The actionable objective (`mtObj`, written from `flightObjectiveWords(...).objective` near `hud.js` line 5245) is the persistent surface and is never hidden. The tutorial caption (`tutorialTrackerCaptionText` / `paintTutorialTrackerCaption`, `hud.js` lines 390-425) yields when its normalised text equals the objective text (case-insensitive, trailing punctuation and runs of space stripped); it returns when the texts differ. Swarm round 1 belongs to `fh2-content-first-hour-one-teaching-ledger`; this job is the Adventure tracker only. The radar half of the old brief is dropped: no advisor ruling covers it.
- **Build:**
1. Add exported `isSameInstruction(a, b)` to `src/ui/hud.js` (the normalisation above).
2. At the call `paintTutorialTrackerCaption(mtTime, ...)` (about line 5232) pass the objective words text and return false (caption hidden) when `isSameInstruction(caption, objective)`.
3. Test: caption "Rope the loose rock." against objective "Rope the loose rock" gives one visible surface; a different caption stays.
4. Shoot `flight-first-use,flight-tutorial-card` and open them. If a separate card element (not the caption line) is what repeats the objective, apply `isSameInstruction` at that element's writer too and say which in the report.
- **Files:** `src/ui/hud.js`, `test/objective-surface-once.test.mjs`. **Lane:** screens
- **Deletes:** The duplicate caption paint when it repeats the objective.
- **Done means on:** Adventure first flight: the opening objective shows once.
- **Check:** `node --test test/objective-surface-once.test.mjs test/hud-flight-attention.test.mjs`; `node scripts/ui-bench.mjs --shot=flight-first-use,flight-tutorial-card`.
- **Budget:** 25 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0
