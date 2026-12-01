# CX-007: Player bots that play like a person and report whether the game was fun

Chunk: M · Wave 1 · Parallel-safe with CX-006 (CX-006 consumes these) · Conflicts: none (new `src/testing/bots/**`)

## Why
Every "is it fun / does it read / is it reachable" claim today needs a capture and human eyes. A bot that plays the
ordinary route, using only the inputs a player has, makes most claims measurable and lets you iterate 50 times an hour
instead of 5.

## Creative call (the lead's, already made)
- **Contextualize:** the bot must not be an aimbot that trivialises the game, or its "fun" numbers mean nothing.
- **Approaches considered:**
  - (A) scripted waypoints;
  - (B) utility AI with player inputs only;
  - (C) recorded human replays;
  - (D) a reinforcement-learned agent;
  - (E) a "persona" bot whose skill and style are dials.
- **Chosen:** B+E. A utility-AI pilot that can only press what a player presses, with persona dials. Persona dials:
  - **Skill:** the reaction time 180-450 ms, aim error 2-12°.
  - **Style:** Gunner, Bruiser, Rigger, Conjurer, Juggernaut or Ghost, from `01_THE_GAME.md` §4. A style weights
    which verbs it reaches for.
- **Amplified:** each persona speaks its intent into a log line every time it acts ("latching rock 412 to throw at
  wasp 88"). The run reads as a story, and you can grep "did the Rigger ever swing around something heavier?".
- **Anchor:** this is how game studios run automated "bot playthroughs" (e.g. Rare's Sea of Thieves bots for test
  coverage); the bot plays through the real input layer, never by teleporting.

## Build
1. `src/testing/bots/pilotBot.js`. It reads only what the player could see: the render snapshot and the HUD state, not
   private sim state.
   - It emits inputs through the same input intents the keyboard and mouse use: `src/ui/input.js`, `bindings.js`.
   - It plays headless against the sim worker, deterministic with a seed.
2. Personas: `src/testing/bots/personas.js`, holding the six styles × three skill levels (novice, ordinary, expert).
3. Fun metrics, written per run to `.devshots/bots/<run>/metrics.json`:
   - **ten-second test:** the percentage of 10 s windows in which something was thrown or knocked and something reacted
     (`01_THE_GAME.md` §8.2);
   - **room kills:** the share of kills made by the room (rocks, machinery, hazards) versus bullets (law 3);
   - **verb use:** counts of Line latches, throws, swings, power casts and gun shots;
   - **the hummingbird check:** for a light hull latched to something heavier, the angular velocity of the ship
     around the anchor (law 1);
   - **danger reads:** the time from an enemy's attack telegraph starting to the bot's evasive input (a proxy for
     readability);
   - **stuck and dead ends:** any objective, enemy or door that stays unreachable for over 20 s.
4. Runners: `node scripts/bot-run.mjs --mode=swarm --rounds=1-5 --persona=rigger:ordinary --seed=73311` and
   `--mode=adventure --route=first-hour`.

## Targets
| Target | Measure |
|---|---|
| An ordinary Gunner clears Swarm rounds 1-5 on seed 73311 in 5 of 5 runs | `bot-run` ×5 |
| A novice clears round 1 in at least 4 of 5 runs, and dies by round 8 in at least 3 of 5 (the game is not trivial) | `bot-run` |
| The ten-second test is ≥ 80% for every persona in rounds 1-5 | `metrics.json` |
| One Swarm round runs headless in ≤ 20 s of wall time (≥ 6× real time) | `time` |
| The Adventure first-hour route completes headless in ≤ 4 min | `time` |

## Done when
Both runners work, the metrics file is documented in `src/testing/bots/README.md`, and CX-006 uses them.

## Don'ts
- The bot never reads hidden sim state to aim, and never calls sim functions directly. Inputs only.
- No wall-clock sleeps.
