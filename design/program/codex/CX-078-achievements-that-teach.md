# CX-078: Achievements and statistics that teach the game's depth instead of counting chores

Chunk: I/F · Wave 5 · Owners: the achievements and statistics screens (bench `achievements`, `statistics`) and their
data

## The lead's call
Achievements point at verbs and builds a player has not discovered. They never count grind. Each one is a sentence of
the game:
- "Swing around something 10× your mass";
- "Kill two Wasps with one thrown Wasp";
- "Bury a carrier under 20 rocks";
- "Tie two pirates together and leave";
- "Win a Swarm round using only room kills";
- "Dock at Helios with a Wasp still latched";
- …

Write 30, one per verb and build combination. Titles and sentences come from the lead's `CX-078-list.md`, or
`COPY-PENDING`. The game's voice applies (CX-056).

## Build
1. 30 achievements as data with sim-event predicates (deterministic, tested).
2. **Statistics:** the screen shows a player's *style* (CX-024's build sentence across all runs), favourite verb, room
   kill share, tonnes moved (Line Class, CX-046) and best moments (CX-024 stills). No 100-row tables (§7).
3. **A pop-in toast** on unlock: the HUD finish's slide-in, 2 s, never over the action's centre.

## Targets
| Target | Measure |
|---|---|
| Each achievement's predicate has a test that triggers it | `node --test` |
| The bot unlocks ≥ 10 of 30 in a 2 h mixed session (reachable, not grind) | the bot |
| The bench shots pass | the bench |

## Don'ts
- No "kill 1,000 enemies". No achievement that rewards repetition without a new verb.
