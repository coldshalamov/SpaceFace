# fh2-content-first-hour-checkpoint-catch-up-hands: Starting a run at a banked zone deals the hands you earned to get there

- **Player gets:** After clearing round 10 you can open the next run at round 11. Before round 11 you are dealt, one after another, the same hands those ten rounds would have given you, and you pick fast.
- **Feel / skill / environment:** Feel: a restart that does not throw the climb away and does not hand you a build for free. Skill: the zone you cleared is the proof; the picks are yours again, and your build can differ. Environment: none.
- **Design call:** Advisor call 1 ("runs start equal, all power is earned in the run") and the 12-08 ruling ("outside the run, stars and challenges still unlock options, never stats"). A checkpoint exists today (`swarmCheckpointStartWave`, Run Over line "Checkpoint banked, next run can open at Round N") and a run opened at round 11 with no hands would be a bare gun in a late round: the bug this job fixes. Rule: a run launched with `startWave = N > 1` is dealt `N - 1` hands from the ordinary hand rules (one rank-up, one partner, one wild; the first hand always contains +1 Shot), one after the other in the existing card UI, no timer, before round N spawns. Hands are drawn from the run's own seed (`state.rng`), so replays are deterministic. The player may pick each at their own speed; a "pick for me" button is not added (a build is a choice). Zero Scrap stays (`swarmCheckpointPurseFor` returns 0). No other perk is granted. The draft path is the one hand engine from `fh2-feel-swarm-curve-04`; this job only queues extra deals through it.
- **Build:**
  1. In `src/systems/runSession.js`, when a run begins with `startWave > 1`, bank `startWave - 1` pending hands before the first round arms; the round-advance gate (already waiting on "no hand open and no banked pick" after `fh2-content-first-hour-first-hand`) holds round N until all are resolved.
  2. Test: a start at 11 deals ten hands, the first containing +1 Shot, in a fixed order for a fixed seed; a start at 1 deals none; an old save with a checkpoint loads and launches.
  3. Door copy ("Opens with 10 hands to pick") is `fh2-content-first-hour-door-goal-line`, not here.
- **Files:** `src/systems/runSession.js` (shared dirty file: commit only your hunks), `src/systems/survivalDraft.js`, `test/swarm-checkpoint-hands.test.mjs` (new). **Lane:** sim
- **Deletes:** none.
- **Done means on:** the Swarm door's checkpoint start on the ordinary route.
- **Check:** `node --test test/swarm-checkpoint-hands.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-first-hand, fh2-feel-swarm-curve-04
- **Wave:** 3
