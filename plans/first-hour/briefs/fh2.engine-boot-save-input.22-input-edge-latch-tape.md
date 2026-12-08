# fh2-engine-boot-save-input-22-input-edge-latch-tape: A tap during slow motion is never lost, and replays record the exact intent of every tick

- **Player gets:** In telekinesis slow time (the world at 0.03 speed) a press or release is applied once, on the first tick it can be, never swallowed, never doubled, and a quick tap keeps both its press and its release.
- **Feel / skill / environment:** Feel: the slow-time verbs always answer. Skill: precise release timing in bullet time pays off, the throw leaves when you let go, and a rope release inside one frame gap still lets go. Environment: slow time is the mastery tool, so its controls must never drop an edge.
- **Design call:**
- `engine.wire-edge-latch-tape`, I2 and table C row 13. The failure is any wake where edges and ticks do not line up one to one: a wake that runs ZERO ticks (at 0.03 speed most wakes run none), a wake that runs several, or a press and a release both landing between two ticks.
- The rule: edges persist in the ring until a tick consumes them; a wake that runs zero ticks consumes nothing, so its edges are still there at the next wake. Edge-carrying samples are assigned to ticks in order, one sample per tick; held and analog levels persist across the ticks of a wake. A tap (press and release inside one gap) is delivered as press on tick N (level true during N) and release on tick N+1, never merged into one tick and never reduced to a level; if a wake has more edge samples than ticks, the remainder waits for the next wake (the ring never drops edges). The worker records `intent[tick]` as the packed `INTENT_FRAME` (16 words per tick) after draining, so a replay never depends on frame timing.
- This job lands the latch and the intent frame. Job 22b moves the readers off `ACTION_KEYS`, deletes it and re-records; 22 and 22b land in one commit, and `check:sim` and the lock are judged there.
- **Build:**
1. Edge persistence and per-tick edge assignment in the worker drain; per-tick intent record.
2. Tests in `test/input-edge-latch.test.mjs`: (1) a zero-tick wake at 0.03 speed keeps the press and delivers it once on the next ticked wake; (2) a tap inside a single gap yields press on tick N and release on tick N+1; (3) press, release, press across a 3-tick wake yields one edge per tick in order; (4) the intent tape replays to the same hash.
- **Files:** src/core/wholeSimBrowserWorker.js, src/runtime/laneSimulationService.js, src/core/simLaneMain.js, src/core/inputRing.js, src/systems/input.js, test/input-edge-latch.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing here (the `ACTION_KEYS` snapshot goes in 22b).
- **Done means on:** Every session; most felt under telekinesis.
- **Check:** `node --test test/input-edge-latch.test.mjs`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-20-input-ring-kbm-sampler, fh2-engine-boot-save-input-21-input-ring-pad-touch
- **Wave:** 3
