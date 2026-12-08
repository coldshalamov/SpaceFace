# fh2-look-screens-run-over-best-moment: Run Over names your best moment

- **Player gets:** Run Over carries one line about the best thing you did ("Fastest wipe: 6 Wasps in one throw") under Kiln's line.
- **Feel / skill / environment:** Feel: your run ends on your highlight. Skill: the clearest mark of skill gain. Environment: the room you used is named.
- **Design call:** `survivalResults.js` already computes `bestMomentFor(...)` into `result.bestMoment` every run (line 1278); `runOverLine` in `crucible.js` (line 5337) stopped reading it. The line is its own element `.sf-runover__best` placed after `.sf-runover__quote` (line 4668), never appended to the quote text, so the quote rewrites in `fh2-content-first-hour-run-over-build-and-again` and `-kiln-wager-and-run-over-line` cannot collide. One line, ellipsis clamp, styled in `crucibleResultsLayouts.js` (the real file name). The kill-cam film is NOT restored: `fh2-content-first-hour-kill-record-delete` wins. No dependency on the content jobs.
- **Build:**
1. In `crucible.js` add the element after the quote when `result.bestMoment && result.bestMoment.text`.
2. Style it in `crucibleResultsLayouts.js`: read face, ellipsis, below the quote.
3. Test with and without a best moment.
- **Files:** `src/ui/screens/crucible.js`, `src/ui/orrery/crucibleResultsLayouts.js`, `test/run-over-best-moment.test.mjs`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** Every Swarm death or win.
- **Check:** `node --test test/run-over-best-moment.test.mjs`; `node scripts/ui-bench.mjs --shot=crucible-results,crucible-results-win`.
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
