# CX-030: Adventure's first hour plays clean from undock to the second job, with zero dead ends

Chunk: D · Wave 3 · Owners: `src/systems/onboarding.js`, `src/systems/world.js` (dock), `src/core/dockRange.js`,
`src/systems/travelLanes.js`, the encounters (`src/data/encounters/**`), the station UI, and
`design/overhaul/25_FIRST_HOUR_PLAN.md` + `05_ADVENTURE.md`

## The truth (2026-12-01)
The show route:
- undock;
- reach the beacon;
- Helios;
- **dock** (fixed by ADV-BERTH-1);
- the job board;
- accept the first job;
- undock;
- the **first-haul ambush** (beat 11: "a small Wasp attack waits at a dead stretch, with loose rocks sitting nearby
  for you to use. The road is meant to teach you to throw your way out");
- the payout.

Residuals:
- two Lantern Ward lamps read as freestanding near the Candle Fleet;
- the opening's towable cargo pod draws as a lit grey box while its payload body is pending;
- a big flat dark slab at the berth in frame `009-beat-docked.png`.

Read the receipts of BEAT-11-LOOK-1, FRAME-QA-6 and ADV-BERTH-1 in `.devshots/director/marathon/`.

## Build
1. **The route bot** (CX-007 `--route=first-hour`) runs the whole hour, extended past the show beats:
   - the payout;
   - the second job choice (two offers: a haul and a fight);
   - the first mining run (CX-032);
   - the first upgrade purchase.

   Every objective must advance within 180 s.
2. **Fix every dead end the bot finds,** at the cause.
3. **The ambush teaches the throw.** The ambush spawns only when ≥ 3 loose rocks are within reach. If the player
   kills a Wasp with a thrown rock, the radio says the lesson line (copy: CX-056 table `ambush-throw-praise`). If not,
   after the fight the radio hints once (`ambush-throw-hint`).
4. **The residuals:**
   - the Lantern Ward lamps stand on station geometry or move with their district (a content call already made:
     mount them on the fleet's hull);
   - the cargo pod's authored payload is resident before the opening (CX-004);
   - identify and texture the dark slab.
5. **The payout:** credits roll up on the HUD (CX-055's rolling numbers), and the job card shows "Paid" with the
   amount. One line of radio from the dispatcher (CX-060's cast).

## Targets
| Target | Measure |
|---|---|
| The first-hour bot completes the extended route on 5 of 5 seeds in ≤ 40 min of sim time | `bot-run --mode=adventure --route=first-hour` |
| 0 objectives stall over 180 s | the bot log |
| The ambush: ≥ 3 rocks within 250 WU at the trigger in 5 of 5 runs, and a rock kill is possible | the bot |
| Filmstrips: the dock, the ambush (latch, throw, kill), the payout | the frames |

## Don'ts
- No mission-fail flags. Failure mutates the situation (the craft floors).
- No text walls. Teach by play (CX-057).
