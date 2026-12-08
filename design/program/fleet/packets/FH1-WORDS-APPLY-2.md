# FH1-WORDS-APPLY-2 — the first-hour screens the first words pass skipped say one name per thing

Seat: fusion4 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: `.devshots/codex/deep-review/sweep-0107/rows/words.json` holds 60 rows `{screen, file, line, old, new, why}`.
FH1-WORDS-APPLY applied the rows outside the files other builders held this morning. Those builders are done; apply
the rows they skipped: **6, 7, 8, 9, 10, 11, 16, 22, 23, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52**
(`src/ui/screens/crucible.js`, `src/ui/screens/newGame.js`, `src/ui/alerts.js`, `src/ui/hudAttention.js`,
`src/ui/controlPrompts.js`, `src/ui/screens/help.js`, `src/ui/screens/settings.js`, `src/ui/screens/gameOver.js`).
Find `old` at or near `line` (`git grep -n -F`), replace with `new`. If `old` is gone (already changed), skip and list
it. Where the same old string is produced in a second place the row did not list, change it too and say so. Never
change an identifier, a save key, a data id or a localization key — only text a player reads.

Rules that override a row's `new` text (lead, 12-07):
- The Line is F. Its grammar today: tap F ropes the body under the aim (or the Shift-Tab object); HOLD F reels it in;
  RELEASE throws it at the Tab lock. Right mouse is Telekinesis. Read the live behaviour in `src/systems/input.js` and
  `src/systems/masslineThrow.js` and write every glossary/toast line about the Line to match it exactly. Row 22 becomes
  a toast that teaches that grammar in under 8 words (e.g. "Hold F to reel. Let go to throw.").
- Run Over plate (`crucible.js`): the early-exit plate prints "Run ended" as the title and "Run ended at round 6. Best
  chain 24." under it. Do not say it twice: keep the title, and make the line "Round 6. Best chain 24." (keep the
  "Wasp took you out. Best chain 24." form for deaths and "Cashed out at round 8." as is). The headline-case rows
  6-10 apply to whatever titles the plate prints now (7a93d1319cd just rewrote it; read HEAD, not the row's line number).
- `src/systems/onboarding.js` rows 14-15 are NOT in this packet (another seat holds that file).
- `src/ui/controlPrompts.js` lines ~96, 97, 106, 107 still say "Draw with pointer to fly; pause to clutch".
  Draw-to-fly was deleted on the owner's order. Delete that segment from all four. If the line then lists no mouse
  verb, add the live ones ("Right mouse: telekinesis · F: Line"). `scripts/check-overnight-playable.mjs` ~178-181
  asserts the draw wording: change it to assert the new wording.

Number: rows applied 0 → every listed row (list applied, already-done, and refused rows with a reason), plus the Run
Over line no longer repeating its title.

Budget: 75 minutes.

## Files
The eight files above, the tests that pin their strings (`git grep -l -F "<old>" -- test`), and the localization
catalogs the regen writes: run `node scripts/extract-localization.mjs --write` (read its usage first) and then
`npm run -s check:m6:localization`. `src/ui/hud.js` and the catalogs may carry other agents' uncommitted hunks: run
`git diff -- <file>` first and commit ONLY your hunks (`scripts/fleet/own-commit.sh`).

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests>`
  (at most 8 test files per call).
- One still: `node scripts/ui-bench.mjs --shot=crucible-results-early` and `--shot=settings` (seconds, no game boot).
  Open both PNGs and look: no clipped or wrapped label you introduced.
- UI is not simulation: no 47-A run needed.
- `node scripts/fleet/head-link-check.mjs` after you commit.

## Do not touch
`src/systems/**`, `src/ui/powerRail.js`, `src/ui/swarmTeaching.js`, `src/ui/swarmJuiceHud.js`, `src/data/**`,
`src/render/**`, any golden or replay file.
