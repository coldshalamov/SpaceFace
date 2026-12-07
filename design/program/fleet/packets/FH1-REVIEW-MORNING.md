# FH1-REVIEW-MORNING — this morning's landed work reviewed for real defects before the owner plays it

Seat: deepseek.

Changes: no code. About 40 commits landed on master since 05:05 EST 12-07 (`git log --no-merges --since="2026-12-07 05:05" --format="%h %s"`): screens waves 4-8 (words, one tracked-job reader src/ui/trackedJob.js, armory never fails, Swarm front Enter, fresh-seed Play again, deleted quick start), engine E7 words and E8 starter jobs, render Helios sky and hull rim, save Continue keeps the tracked job. Review the ones that touch the game (skip commits that only touch plans/, design/, docs/ or .devshots/). Read each with `git show <sha>` and the current code with `git show HEAD:<path>`.

Judge each commit against its own message and these engineering facts:
- Does the code do what the message claims, on the ordinary path a player meets (not a test seam, not behind a switch)?
- Was the replaced code deleted with every caller moved? `git grep` each deleted name at HEAD: a dangling import or a reader of a deleted field is a bug.
- A new second path, a duplicate constant or a competing implementation of the same idea?
- Was a test weakened (assertion removed or loosened without the rule changing)?
- Simulation files (src/core, src/systems, src/sim, src/ai, src/combat) must not import three or touch the DOM, and must use state.rng / state.simTime, never Math.random(), Date.now() or performance.now().
- A diff that rewrites a whole file (nearly every line in `git show --stat`) is a line-ending flip.
- Player-facing words: plain, sentence case; a string the player reads must match what the code does.
- Saves must keep loading.

Report only real defects with evidence (file, line at HEAD, what breaks for a player or a developer). Style preferences are not defects. A clean commit gets no row.

Write `.devshots/codex/deep-review/sweep-0107/verified/review-morning.json`: an array of `{ commit, file, line, severity: "bug"|"risk", problem, evidence, fix }`. Write it as you go so a cut session keeps its work.

Number: commits reviewed out of commits in scope; defects found.
Budget: 75 minutes.

Files: only the one JSON file above. Do not edit code.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots. Search with `git grep` (never `grep -r` from the repo root; never `git log -S`, `-G` or `--all`).

## Rules
- Read-only in the repo: never edit, checkout, restore, reset, stash, add or commit anything.

## Report
Lead with done or not done. Then the counts, each defect in one line (worst first), and the file path.
