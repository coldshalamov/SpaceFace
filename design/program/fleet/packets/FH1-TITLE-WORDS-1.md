# FH1-TITLE-WORDS-1 — the title screen speaks plainly and Load is dim with no save

Seat: neon1. Build it, commit by exact paths. Do not push. No game boots. Words and one UI state only.

Changes: the first screen of both doors still carries jargon and a backwards dialog (row recheck wf_cae470c9-2ff, 12-07):
- `src/ui/screens/mainMenu.js` ~453 `TITLE_STRAPLINE = 'A space brawler where everything has mass.'` -> `'Rope it, throw it, fight.'`
- the comfort offer (~62-66) reads backwards: title 'Comfort preset', body 'Play as-is, or start with calmer motion...', and
  cancelLabel 'Turn on comfort preset'. Make it: title 'Start with a calmer picture?', confirm button 'Start calmer'
  (confirm turns the comfort preset ON), the other button 'Play as-is'. Swap the handlers if needed so confirm enables
  comfort. The word 'preset' leaves the player-facing text.
- mode glosses (~506-513): swarm -> 'Quick fights. Rope, throw, survive.'; physics -> 'Fly the orbit challenges'.
  Update the matching aria-labels (~681-682) if they repeat the gloss.
- Load with no save: when there is no save (`this._latestSave` empty, or the state `setScreenButtonReady` ~1051 already
  reads), the Load button is shown disabled (dimmed, not focusable, aria-disabled) instead of live.
Then regenerate the catalog: `node scripts/extract-localization.mjs --write` and `node scripts/extract-localization.mjs --check`
(commit the catalog files in the same commit; if `--check` fails because of OTHER agents' dirty files, say so and
commit only your source edits).

Number: title-screen strings with jargon or backwards meaning: 4 -> 0; Load live with no save: yes -> no.

Budget: 40 minutes.

## Files
`src/ui/screens/mainMenu.js`, `src/ui/orrery/titleDoorsLayouts.js` (only if the disabled Load needs a style),
`src/localization/catalogs/en-US.generated.js`, `.json`, `readiness.generated.js`, and any test that pins the old strings
(`git grep -l "everything has mass\|Comfort preset\|Turn on comfort" -- test`): rewrite its expectation to the new text.
Run `git diff -- <file>` first; another agent's hunks stay out of your commit (`scripts/fleet/own-commit.sh`).

## Check
- `node --check` on every JS file you touch.
- ONE screenshot: `node scripts/ui-bench.mjs --shot=<the title shot id>` (read docs/UI_VISUAL_ITERATION.md for ids),
  open the PNG and confirm the strapline, the Load state and nothing clipped. Put the PNG path in the receipt.
- Run only the tests that pin these strings, through
  `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <files>`
  (at most 3 files). No other test runs.

## Do not touch
Anything outside the files above. Never write the word "demo".
