# fh2-content-first-hour-run-over-teach-line: Run Over tells you what beat you and what answers it

- **Player gets:** One line under the killer: the plain answer to what killed you ("Lancer: Tab and lead it"), and one line naming the next round with Kiln's question for it ("Round 8, Breadcrumbs: dinner is served, mind your feet").
- **Feel / skill / environment:** Feel: a loss that points forward. Skill: the answer is the verb you did not use; the next-round line is the chapter you are about to meet. Environment: the next round's room rule is named so you can plan for it.
- **Design call:** Screens half only: draw `result.teach` (from `run-over-teach-data`) as two quiet lines under the killer in `crucible-resultsLayouts.js`. Kiln's Run Over line stays above (call 2: "the stat stays under her line"). No overlap with the build panel at any viewport.
- **Build:**
  1. Draw the two lines from `result.teach`.
  2. Walk crucible-results at 1536x864, 1280x720 and phone.
- **Files:** `src/ui/screens/crucible.js`, `src/ui/orrery/crucible-resultsLayouts.js`, `test/swarm-run-over-teach.test.mjs`. **Lane:** screens
- **Deletes:** none.
- **Done means on:** every Swarm death on the ordinary route.
- **Check:** `node scripts/ui-bench.mjs --shot=crucible-results`, `--shot=crucible-results-early`, open the PNGs, then `--walk`; `node --test test/swarm-run-over-teach.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-run-over-teach-data, fh2-content-first-hour-kill-record-delete, fh2-content-first-hour-bridge-hints
- **Wave:** 4
