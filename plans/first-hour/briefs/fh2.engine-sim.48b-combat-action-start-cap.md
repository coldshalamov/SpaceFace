# fh2-engine-sim-48b: A chain of simultaneous attacks starts over a few ticks, never as one long step

- **Player gets:** A bomb chain, a stunt payoff or a wing opening fire together resolves over at most three ticks; the player's own attack always starts the tick it is pressed.
- **Feel / skill / environment:** Feel: the payoff of a chain lands with its pulse intact. Skill: a skilled chain is never punished with a stall; the player is first in line. Environment: all arenas.
- **Design call:**
  - Split out of job 48 (the critic: four rules in busy files do not fit one 90-minute job). Same evidence: `actions` max 130 ms against a 1.33 ms mean; requests in `state.combat.actions.requests` all start in the tick they are queued.
  - Rule: requests start in FIFO order, at most `COMBAT_ACTION_STARTS_PER_TICK = 16` per tick. The player's requests are exempt and first. The remainder waits one tick; AI cooldowns absorb it. A deferred request keeps its original timestamp, so cooldown start and kill credit use the time of the request, and its fire cue is emitted when the action starts (the only visible effect is at most two ticks of delay, 0.033 s, and only above 16 simultaneous starts).
  - Exports the constant, records `diag.actionStartsThisTick` for job 51, and a test line fails if the constant is removed.
  - Replay-moving only above 16 starts in one tick; judged "plays the same". Record into `--dir=.devshots/lock/fh2-engine-sim-48b`. `src/combat/kernel.js` carries another agent's uncommitted hunks: commit only your own.
- **Build:**
1. FIFO queue with the cap and the player exemption in the action start path; exported constant and counter.
2. Test (test/combat-action-starts.test.mjs, new): 40 simultaneous requests start 16, 16, 8 over three ticks with the player's first; a deferred request keeps its timestamp; the player's request never waits; one line fails if the constant is missing.
- **Files:** src/systems/actions.js, src/combat/kernel.js, test/combat-action-starts.test.mjs (new). **Lane:** sim
- **Deletes:** the unbounded same-tick action start.
- **Done means on:** Always; the only action start path.
- **Check:** node --test test/combat-action-starts.test.mjs and the combat tests through own-tree with your files; npm run -s check:sim (a moved hash is the budgeted case: name the replay).
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-48
- **Wave:** 2
