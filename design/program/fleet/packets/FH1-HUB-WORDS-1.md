# FH1-HUB-WORDS-1 — the station hub's service strip and notes say one thing plainly

Seat: zcode. Build it, commit by exact paths. Do not push. No game boots. Words plus one row of layout.

Changes: the hub is the first screen after the first dock (row recheck wf_cae470c9-2ff):
1. `src/ui/station/concourseModel.js` ~198, ~241, ~333: 'Need N cr' -> 'You need N cr'.
2. `src/ui/station/concourseModel.js` ~37, 42, 64, 65, 83, 95: 'berth' / 'Berth open for docked vessels.' as the station
   type or fallback note -> 'station' phrasing ('Station open for docked ships.'). The game says 'dock' and 'station' for
   this place everywhere else (the first ticket now reads 'dock repairs').
3. `src/ui/station/screens/concourse.js` ~171-219: Repair, Refuel and Rearm sit on ONE row with auto-width buttons (no
   stretched full-width strip), and the Shipyard door subtitle stops repeating the hull percentage the strip already
   shows. Do the layout inside concourse.js's own styles; do NOT edit `src/ui/orrery/stationStandard.js`.
Then regenerate the catalog: `node scripts/extract-localization.mjs --write` and `--check` (same commit; if `--check` fails
only because of OTHER agents' dirty files, say so and commit only your source edits).

Number: hub strings with jargon or a second name for the station: 9 -> 0; service strip rows: stretched -> one auto row.

Budget: 45 minutes.

## Files
`src/ui/station/concourseModel.js`, `src/ui/station/screens/concourse.js`, the three localization catalog files, and tests
that pin the old strings (`git grep -l "Need .* cr\|Berth open\|berth" -- test` restricted to concourse tests).
Run `git diff -- <file>` first; another agent's hunks stay out of your commit (`scripts/fleet/own-commit.sh`).

## Check
- `node --check` on every JS file you touch.
- ONE screenshot of the station hub: `node scripts/ui-bench.mjs --shot=<the concourse/hub shot id>` (ids in
  docs/UI_VISUAL_ITERATION.md); open the PNG; the strip is one row, nothing clipped. PNG path in the receipt.
- Only the tests that pin these strings (at most 4 files) through
  `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <files>`.

## Do not touch
`src/ui/orrery/stationStandard.js`, the Jobs screen, anything outside the files above. Never write the word "demo".
