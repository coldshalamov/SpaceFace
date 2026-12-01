# CX-020: Thirty composed rounds. Each round has a name, a cast, a twist and a moment, and a bot proves it

Chunk: C · Wave 3 · Owners: `src/data/swarmCourse.js` (`courseRound(n, name, line, twist)` for all 30), the survival
wave director (`src/systems/survivalWave*.js`), `design/overhaul/04_SWARM.md`, and doc 12 (the course: grep `12_` under
`design/`). Read SWARM-LATE-ROUNDS-1's receipt first: it may already have built part of this.

## The rule
R19: fights are **composed encounters of distinct kinds**, dozens not hundreds (memory: the owner withdrew the full
horde). A round is a little set piece:
- a cast (which kinds, how many, from where);
- a twist (a rule or a room change);
- a moment (the beat the round is remembered by).

The names exist ("Hot Potato", "Mind the Gap", …), and each round's twist must deliver its name.

## Creative call (made)
- **Approaches to a round's identity considered:**
  - (A) its cast alone;
  - (B) a room change (doors open, a crusher wakes, the lights die);
  - (C) a rule twist (only room kills pay, the floor tilts);
  - (D) a guest (a named rival);
  - (E) a set piece (the room moves).
- **Chosen:** every round has one cast and exactly one twist drawn from B, C or E. A guest (D) appears only on rounds
  divisible by 5, which are the bosses (CX-021).
- **Amplified:** **the round title IS a promise.** The round plate shows the name and a one-line rule ("Hot Potato —
  the bomb passes to whoever touched it last"), and the twist keeps that promise within 10 s of the round starting.
- **Anchor:** WarioWare and Black Ops Zombies' special rounds. You remember round 7 because it was the round where X
  happened.

## Build
1. **A round table audit:** for rounds 1-30, list the name, cast, twist and the moment. Rounds whose twist does not
   deliver the name get a new twist, from the twist library below. The copy for each round's one-liner is written by
   the lead in `design/program/codex/CX-020-round-lines.md`. If that file is missing, use the line already in
   `swarmCourse.js` and mark `COPY-PENDING`.
2. **The twist library** (sim mechanics, deterministic, each a small module):
   - `lights-out`: only hull lights and muzzle flashes light the room for 20 s;
   - `crusher-wake`: the arena's crushers go live;
   - `low-gravity-floor` (R26, bounded places only);
   - `only-room-pays`: bullets do half damage, room kills 3× scrap;
   - `hot-potato`: a live bomb latches to whoever touched it last;
   - `mind-the-gap`: the floor splits and the void between kills;
   - `convoy`: an armoured freighter crosses, and killing its escorts drops scrap;
   - `magnet-storm`: the Line pulls 2× harder;
   - `mirror-pack`: enemies copy your last power after 3 s;
   - `rock-rain`: a dense asteroid stream crosses the arena;
   - `well-tide`: a gravity well drifts across (CX-014);
   - `totem-drop`: a towable hazard spawns (CX-016).
3. **Cast composition:** 2-4 distinct enemy kinds per round, a total of 8-30 hostiles in rounds 1-10 and 20-45 in
   rounds 20-29, entering from readable gates in waves of 3-8.
4. **Pacing:**
   - round length is 60-150 s for a competent player (the CX-007 ordinary persona);
   - the stragglers come to you (STRAGGLERS-1, landed 2026-12-01).

## Targets
| Target | Measure |
|---|---|
| Every round 1-30 clears for an expert bot, with length 60-150 s for the ordinary bot (rounds 1-15) | `bot-run --rounds=1-30` |
| Each twist is observable in the sim log within 10 s of the round starting | a test per twist |
| Round-to-round novelty: no two consecutive rounds share a twist, and no round shares cast plus twist with another | a table test |
| Filmstrip per twist, at its moment | the frames |

## Don'ts
- No horde over 45 hostiles. No difficulty by HP scaling ("never scale hit points": the craft floors).
- Rounds 1-5 are the show route: change them only if the bot and the frames prove the round is better. Keep a golden
  of rounds 1-9 (SWARM-LATE-ROUNDS-1 added one).
