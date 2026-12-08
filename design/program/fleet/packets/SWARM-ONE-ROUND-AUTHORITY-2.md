# SWARM-ONE-ROUND-AUTHORITY-2 — round 2 fields the two Lancers its card names; the card's verb reads the course entry

Seat: Claude Sonnet builder. Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: SWARM-ONE-ROUND-AUTHORITY-1 (389eacfba1b) made the banner, announcer and spawn of Swarm rounds 1-5 read one
course entry in `src/data/swarmCourseCast.js`. Its review left three gaps a player can meet:
1. Round 2's card says "two Lancers snipe from range", and the authored cast spawns exactly 2 Lancers. But the round owes
   a larger body budget, and its reinforcement stream is `[W('wasp_swarmer', 7), W('lancer_sniper', 3)]` (~line 135).
   So about 30% of the stream bodies are extra Lancers, and a player can face 3-5 snipers in the second round.
   Design call (lead): round 2's stream becomes Wasps only (`[W('wasp_swarmer', 10)]`), exactly as round 4 already
   does, so only the two authored Lancers ever spawn. Fix the round's comment and any design note that miscounts the
   Wasps (the authored cast is 4 + 4 = 8 Wasps).
2. The round card's teaching verb (`src/ui/swarmTeaching.js` ~100, `swarmRoundVerbFor` and its helpers
   `shippedQuestionFor` / `templateQuestionOf` / `SWARM_LADDER_VERB_BY_ROUND`) still reads the old wave tables. It
   does not read the course entry. The verbs agree today, but this is a second authority. Design call: for any round the
   course covers, the card's verb is `swarmCourseFor(wave, arenaId).answerVerb` (use the exact accessor the banner and
   announcer already use after 389eacfba1b). Move every caller over, and delete the wave-table lookup and
   `SWARM_LADDER_VERB_BY_ROUND` if nothing else needs them. If a round past the course needs a fallback, keep exactly
   one, documented in place.
3. `the_anvil` (a Swarm capital boss, `src/data/swarmMode.js` ~501, "Guns are noise. Put the room into it.") has no row
   in `ENEMY_JOBS` (`src/data/enemyJobs.js`). Its ship marker, tactical-map glyph and composer cost therefore read null,
   and test/encounter-composer.test.mjs is red ("the_anvil has a job row"). Design call: add
   `the_anvil: row('wall', 'tactical', 20, 'broadside_charge')`, a heavy that is terrain whose answer is throwing things
   at it, like the other capital walls.

Number: round 2 Lancers spawned over the whole round: up to 5 → exactly 2. Rounds 1-5 whose card verb comes from
a second table: 5 → 0. encounter-composer job-row red → green.

Budget: 45 minutes.

## Files
`src/data/swarmCourseCast.js`, `src/ui/swarmTeaching.js` (plus any file that imports the deleted names: `git grep` them
and move each caller), `src/data/enemyJobs.js`, `test/swarm-one-round-authority.test.mjs` (add one assertion that round
2's stream holds no Lancer and one that the card verb for rounds 1-5 equals the course entry's `answerVerb`), and any test
that pins the deleted table (rewrite it to the new rule).
Run `git diff -- <file>` first on each. If another agent has uncommitted hunks in a file you need, commit only your hunks
with `scripts/fleet/own-commit.sh`.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test test/swarm-one-round-authority.test.mjs test/encounter-composer.test.mjs test/swarm-course-cast.test.mjs test/swarm-course.test.mjs test/swarm-first-run-1.test.mjs <the swarmTeaching tests>`
  (at most 8 files per call; `git grep -l swarmTeaching -- test` for the teaching tests).
- `npm run -s check:sim` must print the same hash as before your change (Adventure 47-A does not run Swarm). Say so in
  the receipt. The Swarm replays are re-recorded by the lead at 22:00.
- Commit message in plain words: what a player now gets.

## Do not touch
`src/systems/input.js`, the telekinesis, selection and rope files, `src/render/**`, any golden or replay file.
