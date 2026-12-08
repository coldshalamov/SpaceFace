# fh2-converge-kill-words-sim-marker: The sim marks the multi-kill and hero beats a word may ride

- **Player gets:** Nothing new on screen yet; the sim now says, for each throw, whether it earned a word.
- **Feel / skill / environment:** Feel: the room shouts only when the player did something. Skill: a multi is two or more kills inside one throw window; a hero is the throw that earned the hero hit-stop. Environment: the marker carries the kill position so the word rides the spot.
- **Design call:** Advisor call 1 (README, Feel): kill words only for multi-kills and hero beats. `swarmJuice.js` already counts the multi-kill window (`SWARM_MULTI_WINDOW_S = 0.6` s = 36 ticks, `src/data/swarmJuice.js:154`) and emits `swarm:announce` kind `multikill` and per-kill `swarm:killPopup`. This job adds ONE new event `swarm:word` `{ pos, word, score, credits, mult, kind: 'multi' | 'hero' }`. `multi`: emitted when the window count first reaches 2, and again at each higher count, using the existing `swarmMultiKillWord(count)` text. `hero`: a kill whose `killBeatRecipe(class).hero` is true (capital class, `src/data/killBeat.js`) or whose cause is a thrown body and the victim is heavy or above; the same tick the hero hit-stop is requested, so the word and the stop are one beat. Rate: the SIM does not rate-limit; one `swarm:word` per kill tick at most. The surface (next job) shows one at a time. `swarm:killPopup` stays for score floaters other systems read; only the screen subscription moves.
- **Build:**
  1. Read `_onPlayerKill` in `src/systems/swarmJuice.js` (Grep `swarm:announce`); emit `swarm:word` beside the multikill announce and for the hero case.
  2. Register `swarm:word` in `src/core/eventTrace.js` only if that file lists event names the digest hashes; if the event digest moves, record the changed goldens in a private dir (`--dir=.devshots/lock/fh2-converge-kill-words`) and report the paths: the closeout job `fh2-converge-replay-rerecord-closeout` copies them.
  3. Test `test/swarm-kill-words.test.mjs` (sim half): a lone kill emits no `swarm:word`; three kills inside 0.6 s emit `multi` words at counts 2 and 3; a capital kill emits one `hero`.
- **Files:** `src/systems/swarmJuice.js`, `src/data/swarmJuice.js`, `src/core/eventTrace.js` (only if it lists event names), `test/swarm-kill-words.test.mjs`. **Lane:** sim
- **Deletes:** Nothing yet; the per-kill screen subscription is deleted by the surface job.
- **Done means on:** A Swarm run publishes `swarm:word` on multi-kills and hero beats.
- **Check:** node --test test/swarm-kill-words.test.mjs test/swarm-juice-hitstop-rearm.test.mjs; npm run -s check:sim (a new event name may move the event digest: say so and record privately).
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-hitstop-time-effects
- **Wave:** 1
