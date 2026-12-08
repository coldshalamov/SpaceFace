# fh2-content-first-hour-run-over-teach-data: A death result carries the killer's plain answer and the next round's question

- **Player gets:** Nothing new on screen yet; the result record names what answers your killer and what round comes next.
- **Feel / skill / environment:** Feel: a loss that points forward. Skill: the answer is the verb you did not use. Environment: the next room rule is named.
- **Design call:** Data exists: `ENEMY_JOB_WORDS` (`enemyJobs.js`) gives each kind's `one` and `answer`; `swarmCourseFor(wave)` gives the next round's name, `twist` and `question`. In `survivalResults.js` set `result.teach = { killerAnswer, nextRound }`: `killerAnswer` from the job of the kind that landed the killing blow (a champion shows its affix word instead), never a list, never two lines; `nextRound` is round `highestRoundEntered + 1` for a defeat, or the next zone's first round for a cleared boss round. Words only, no stat. Data only: no string is built in the screen.
- **Build:**
  1. Resolve both words into `result.teach` in `survivalResults.js`.
  2. Test: a Lancer kill yields the Lancer answer; a champion kill yields the affix word; a boss-clear result names the next zone's first round.
- **Files:** `src/systems/survivalResults.js`, `test/swarm-run-over-teach-data.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** every Swarm death.
- **Check:** `node --test test/swarm-run-over-teach-data.test.mjs`; `npm run -s check:sim`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-verbs-again-instant, fh2-feel-swarm-curve-11
- **Wave:** 4
