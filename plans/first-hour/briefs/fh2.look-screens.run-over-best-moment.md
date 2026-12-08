# fh2-look-screens-run-over-best-moment: Run Over names your best moment

- **Player gets:** Run Over carries one line about the best thing you did ("Fastest wipe: 6 Wasps in one throw") under Kiln's line.
- **Feel / skill / environment:** Feel: your run ends on your highlight. Skill: the clearest mark of skill gain. Environment: the room you used is named.
- **Design call (lead, 12-08 18:20):** `e01435735ac` (kill-record delete) removed `bestMomentFor` and `result.bestMoment`, because no screen read them yet. This job brings them back and wires the reader in the same commit, so the data never sits unread again.
  - Restore `bestMomentFor` and the `bestMoment:` field in the results object verbatim from `git show e01435735ac^:src/systems/survivalResults.js`, and restore its test case in `test/swarm-run-over.test.mjs` (also from `e01435735ac^`). The per-kill replay tape stays deleted.
  - It is a pure function over the run's end stats: no per-tick cost.
  - It returns a structure (`kind: 'stunt' | 'chain' | 'round'`), not text. `crucible.js` words it:
    - stunt: the trick's name and the victim, then the round ("Kiln Press on a Wasp, round 4");
    - chain: "{n}-kill chain, round {w}";
    - round: "Busiest round: {k} down in round {w}".
  - No line at all when it is null.
  - The `swarm-restart` replay golden will move, because the results payload gains the key back. Re-record it in the same commit and say so in the message. No other replay may move.
- **Original design call:** `runOverLine` in `crucible.js` stopped reading the best moment. The line is its own element `.sf-runover__best` placed after `.sf-runover__quote` (line 4668), never appended to the quote text, so the quote rewrites in `fh2-content-first-hour-run-over-build-and-again` and `-kiln-wager-and-run-over-line` cannot collide. One line, ellipsis clamp, styled in `crucibleResultsLayouts.js` (the real file name). The kill-cam film is NOT restored: `fh2-content-first-hour-kill-record-delete` wins. No dependency on the content jobs.
- **Build:**
0. Restore `bestMomentFor`, `result.bestMoment` and its test case from `e01435735ac^`, as the design call says.
1. In `crucible.js` add the element after the quote when `result.bestMoment` is non-null, worded from its `kind`.
2. Style it in `crucibleResultsLayouts.js`: read face, ellipsis, below the quote.
3. Test with and without a best moment.
- **Files:** `src/systems/survivalResults.js`, `test/swarm-run-over.test.mjs`, `design/program/engine/replays/swarm-restart.expected.json`, `src/ui/screens/crucible.js`, `src/ui/orrery/crucibleResultsLayouts.js`, `test/run-over-best-moment.test.mjs`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** Every Swarm death or win.
- **Check:** `node --test test/run-over-best-moment.test.mjs`; `node scripts/ui-bench.mjs --shot=crucible-results,crucible-results-win`.
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-07 (it also edits `survivalResults.js` and is building now)
- **Wave:** 2
