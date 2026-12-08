# fh2-content-first-hour-run-over-build-and-again: Run Over shows the build you made

- **Player gets:** Run Over shows your build's name, the ranked cards with pips, the feats you earned and the five-hit list as one line.
- **Feel / skill / environment:** Feel: the build is the trophy. Skill: feats are stamped there. Environment: none.
- **Design call:** Only the build panel. Enter/A/tap restart and timing belong to `fh2-feel-verbs-again-instant` and `fh2-feel-verbs-death-beat`; this job does not touch them. Built against the build-name and feats data; if either is absent, render placeholder rows from the run's card list and fill later. `crucible-doorLayouts.js` is the door, not this screen: untouched.
- **Build:** 1. Panel in `crucible-resultsLayouts.js`. 2. Name line, ranked cards with pips, feats row, five-hit list collapsed to one line. 3. Walk it.
- **Files:** `src/ui/screens/crucible.js`, `src/ui/orrery/crucible-resultsLayouts.js`. **Lane:** screens
- **Deletes:** the old five-hit multi-line block.
- **Done means on:** every Swarm death.
- **Check:** `node scripts/ui-bench.mjs --shot=crucible-results`, `--shot=crucible-results-early`, `--shot=crucible-results-win` at 1536x864, 1280x720 and phone with `--walk`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-build-name, fh2-content-first-hour-mastery-feats, fh2-content-first-hour-one-press-play, fh2-content-first-hour-kill-record-delete, fh2-content-first-hour-first-unlocks-table
- **Wave:** 4
