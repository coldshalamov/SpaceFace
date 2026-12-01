# CX-057: Teach by play. The first ten minutes teach every verb without a wall of text

Chunk: I/C/D · Wave 3 · Owners: `src/ui/swarmTeaching.js`, `src/systems/onboarding.js`, the tutorial cards (bench
`flight-tutorial-card`, `flight-first-use`, `swarm-teach`)

## The rule
Law 6: every verb from minute one. COMBAT-READ-1's lesson: teach "shoot first, then the Line on something big and
slow". The latch accepts the body under or next to the cursor (a generous pick radius in screen pixels).

## Creative call (made)
- **Approaches considered:**
  - (A) tutorial cards;
  - (B) a situation that makes the verb the obvious answer;
  - (C) a ghost replay showing the verb;
  - (D) a coach voice;
  - (E) a reward for the first use.
- **Chosen:** B+E, with one short card per verb (A-lite).
  - Each verb is introduced by a **situation** where it is the obvious answer: a rock between you and a Wasp pack for
    the Line; a clump for Shove; a fleeing scout for Pin.
  - A one-line card appears only when the situation is live and disappears on first use.
  - First use pays: a scrap bonus and the card's tick.
- **Anchor:** Portal's test chambers (the room teaches the tool), and Celeste's screens that set up the move before
  asking for it.

## Build
1. **The verb order** for Swarm rounds 1-3:
   - shoot;
   - the Line on a big slow rock;
   - throw;
   - Pull;
   - Shove;
   - then Pin, Bomb and Plow as their situations come up by round 5.
2. **Situations** placed by the round data: rounds 1-3 get a teaching spawn layout, always physically solvable without
   the verb too.
3. **Cards:**
   - one line of copy each, from `CX-057-cards.md` (the lead's), or `COPY-PENDING`;
   - each shows its key in the player's current input scheme (keyboard, controller or touch glyphs);
   - at most one on screen.
4. **Adventure's opening** uses the same system for the dock, the job, the haul and the ambush throw (CX-030).

## Targets
| Target | Measure |
|---|---|
| A novice bot uses every verb at least once by the end of round 5 in ≥ 4 of 5 runs | the bot |
| No card is on screen longer than 8 s, and never two at once | a UI test |
| Card glyphs match the active input scheme (keyboard, controller, touch) | a test |

## Don'ts
- No pause-the-game tutorials. No text longer than one line.
