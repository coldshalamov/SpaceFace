# FH1-ADVENTURE-START-WORDS-1 — New Game, the ship stats and the first job brief say one plain thing each

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots. Words only.

Changes: the first ten minutes of the Adventure door still carry repeated and cryptic words (row recheck wf_cae470c9-2ff):
1. `src/ui/screens/newGame.js` ~1030 appends ' Try Launch again.' after `failure.text`, which already says
   'Retry Launch; saved games are unchanged.'. Drop the append (keep it only if failure.text lacks any retry sentence).
2. `src/ui/ship/shipStats.js` ~96-103: the stat labelled 'Muscle' (unit 'ram authority') is mass^2 x dash impulse x tow
   class (`muscleRawFor` ~361). Lead call: label 'Ram power'; meaning 'How hard this hull hits when it rams, and how much
   it can haul on the rope.'; unit 'ram' (check how `unit` renders and keep it short; never 'authority'). Keep the id
   'muscle' (saves and code read the id). Also fix any other player-facing 'Muscle' label for this stat
   (`git grep -n "Muscle" -- src/ui src/data` and `src/ui/orrery/stationFlatLayouts.js` ~292).
3. `src/data/economyContractTemplates.js` ~40-47: the first trade job's `details` still carries decline/abort/wrong-load
   and a '180s price correction' line. Cut details to ONE plain sentence about what to carry where; drop the price
   correction line.
Then regenerate the catalog: `node scripts/extract-localization.mjs --write` and `--check` (commit the catalog in the same
commit; if `--check` fails only because of OTHER agents' dirty files, say so and commit only your source edits).

Number: repeated or cryptic first-hour Adventure strings: 3 -> 0.

Budget: 40 minutes.

## Files
`src/ui/screens/newGame.js`, `src/ui/ship/shipStats.js`, `src/ui/orrery/stationFlatLayouts.js` (label text only),
`src/data/economyContractTemplates.js`, the three localization catalog files, and tests that pin the old strings
(`git grep -l "Try Launch again\|'Muscle'\|ram authority\|price correction" -- test`): rewrite to the new text.
Run `git diff -- <file>` first; another agent's hunks stay out of your commit (`scripts/fleet/own-commit.sh`).

## Check
- `node --check` on every JS file you touch.
- Only the tests that pin these strings (at most 4 files), through
  `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <files>`.
- `npm run -s check:sim` must print 5d8d588f... before and after (words only).

## Do not touch
Anything outside the files above; the stat's id, formula, floor or ceiling. Never write the word "demo".
