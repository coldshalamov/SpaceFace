# FH1-WORDS-APPLY-3 — every place that teaches F and right mouse says the same live grammar

Seat: fusion4 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: FH1-WORDS-APPLY-2 and SWARM-ROUND-CARDS-1 found control text outside their files that still teaches an old
grammar (wonky rows 25, 27, 28, 29, 32, 33, 12-07). The live grammar (lead, 12-07, matches
`src/systems/masslineInputGrammar.js` and `src/systems/telekinesis.js`):
- **F, the Line:** tap F ropes the Shift-Tab object, or the body under the aim. Hold F reels it in. Release throws it
  at your Tab lock (or straight ahead with no lock). A tap while roped lets go.
- **Right mouse, telekinesis:** time almost stops. RIGHT-drag lays a box over what you want to throw. LEFT-drag aims.
  Let go of LEFT to throw. Backspace cancels. A right tap with no box leaves at once.

Fix each, in the fewest words that are still true:
1. `index.html` ~446, the static boot flight card: "F: rope something. Tap again to throw it." → "F: rope it. Hold to
   reel, let go to throw." Add one row "Right mouse: telekinesis" if the card has a free row; the card must not grow
   past the frame (check `src/ui/loadingFlightCard.js`, which replaces it at mount: the two must say the same thing).
2. `src/data/inputContexts.js` ~213, 226 and `src/data/swarmControls.js` ~49-50 (SWARM_HELP_ROWS):
   "Line: rope, swing, throw" → "Line: rope, hold to reel, let go to throw". "Telekinesis: slow time, drag boxes, throw"
   → "Telekinesis: RIGHT-drag a box, LEFT-drag to aim, let go to throw".
3. `src/ui/screens/settings.js` ~358: "Telekinesis: open a box, press again to cancel" → "Telekinesis: RIGHT-drag a
   box, LEFT-drag to aim and throw".
4. `src/systems/masslineInputGrammar.js` ~8-10, `reelUnboundHoldSentence` (text only, no logic): add release-to-throw,
   e.g. "Hold the Line to reel in; hold it with S to pay out. Let go to throw. A tap (under 0.16 s) lets go."
5. `src/ui/sandbox/sandboxSetup.js` ~320 Practice room blurb: "Latch, swing, and throw…" → "Rope, swing, and throw…".
Where a test pins the old string, update it. Regenerate the catalogs (`node scripts/extract-localization.mjs --write`)
and run `npm run -s check:m6:localization`.

Number: places that teach an old F or right-mouse grammar: 7 → 0. Check with
`git grep -n -i "tap again to throw\|rope, swing, throw\|slow time, drag boxes\|open a box, press again\|Latch, swing" -- src index.html`,
which must print nothing after your commit.

Budget: 45 minutes.

## Files
The five source files above, `src/ui/loadingFlightCard.js` (only if its text disagrees with the new card),
the tests that pin the strings, and the localization catalogs. `src/systems/masslineInputGrammar.js` is text only.
The catalogs and `src/ui/hud.js` may carry other agents' hunks: `git diff -- <file>` first and commit only your hunks.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests>`
  (at most 8 test files per call).
- One still: `node scripts/ui-bench.mjs --shot=loading` (or the bench id for the boot veil; read the bench's list).
  Open it and check that the flight card fits.
- `node scripts/fleet/head-link-check.mjs` after you commit. No 47-A run (text only).

## Do not touch
Any logic, `src/render/**`, `src/ui/swarmTeaching.js`, `src/ui/powerRail.js` (another seat holds them), goldens.
