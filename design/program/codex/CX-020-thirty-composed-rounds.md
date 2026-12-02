# CX-020: Thirty composed rounds. Each round has a name, a cast, a twist and a moment, and a bot proves it

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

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

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- The course table is `src/data/swarmCourse.js` — `courseRound()` `:29`, `SWARM_COURSE` `:33-78` (30 rows), `swarmCourseFor()` `:112-118`, room-true fixes `:96-104`. The cast table is `src/data/swarmCourseCast.js` — `castRound()` `:84`, `recipeRound()` `:97` (rounds 1-10 are composed recipes through `composeEncounter` `:98`), `SWARM_COURSE_CAST` `:111-388`, `swarmCastFor()` `:396`, `swarmCastIdsFor()` `:406`, authoring check `swarmCourseCastIssues()` `:438`.
- Room twists: registry `src/data/swarmTwists.js:41 SWARM_TWIST_BY_ID`; constants `:18-40` (quiet hold, rush period, sale seconds, lights-out intensity, theft fraction, Yardmaster reversals, rider carry). System: `src/systems/swarmCourseTwists.js` (lifecycle header `:18`). Cards: `src/data/swarmEvents.js` (`swarmEventFor` / `swarmMinorEventFor`; `plate_drift` `:76`, `mine_drift` `:215`, `reef_surge` `:249`).
- Wave director: `src/systems/survivalWave.js` (imports the cast at `:19`), planner `src/systems/survivalWavePlanner.js:65`; materialization `src/systems/waveMaterialization.js`; budgets in `src/data/swarmMode.js` (`SWARM_WAVE_DURATION_TICKS` `:47`, `SWARM_SPAWN_CAP` `:93`, `swarmLevel()` `:992`, `swarmCastQuota()` `:929`).
- UI that shows the promise: `src/ui/swarmJuiceHud.js:91-110`, `src/ui/swarmHudLayer.js:107`, `src/ui/survivalHud.js:207`.
- Golden: `test/swarm-course-golden.test.mjs` with `test/fixtures/swarm-course-golden-r1-9.json`; cast proof `test/swarm-course-cast.test.mjs`; twist proof `test/swarm-course-twists.test.mjs`; shape `test/swarm-round-shape.test.mjs`.

**What already exists**
- All 30 names and one-line twists exist verbatim from doc 12, with a question for rounds 2-10.
- 15 of the 30 rows already name a mechanic: 12 room twists (`delivery`, `lights_out`, `highway_robbery`, `the_law`, `the_yardmaster`, `rush_hour`, `tailgate`, `choir`, `chain_gang`, `everything_must_go`, `black_friday`, `quiet`) and 3 event cards (`plate_drift`, `mine_drift`, `reef_surge`).
- SWARM-LATE-ROUNDS-1 already fixed the late roster verbs and re-proved rounds 11-29 (`.devshots/director/marathon/SWARM-LATE-ROUNDS-1.RECEIPT.md`); its audit table is the best starting copy for the round-by-round table.
- The rounds 1-9 golden exists and is the guard the plan asks for. It re-records with `SF_RECORD_SWARM_COURSE_GOLDEN=1`.
- `composeEncounter` already gives each of rounds 1-10 a cast with gates, timings, formations and one plain-language answer. The plan's "cast + moment" is largely this table.

**Current numbers** (measured by importing the tables headlessly)
- `SWARM_COURSE` has 30 rows; 15 carry a `twistId`, 15 are `null` (rounds 1, 2, 3, 4, 5, 6, 9, 10, 11, 14, 15, 17, 25, 26, 30). The plan's "exactly one twist" is currently a 50% table.
- Opening hostiles per round (sum of the cast rows' packages): r1 10, r2 10, r3 10, r4 10, r5 9, r6 10, r7 11, r8 12, r9 12, r10 6, r11 14, r12 15, r13 16, r14 17, r15 10, r16 19, r17 19, r18 19, r19 19, r20 10, r21 19, r22 19, r23 19, r24 19, r25 7, r26 19, r27 19, r28 19, r29 19, r30 10. Round 10 (6) and rounds 20/25 (10, 7) sit under the plan's 8-30 and 20-45 bands if those count opening bodies; the live cap is 38 (`SWARM_SPAWN_CAP`), hard 40, so "never over 45" is already safe.
- Distinct enemy kinds per round run 1-15; round 28 is the only 15-kind round; rounds 1-2 are one-kind.
- No HP scaling exists: `swarmLevel()` returns 1 for every wave (`src/data/swarmMode.js:992-995`).
- There is no timer: `SWARM_WAVE_DURATION_TICKS = 3600` is documented as "legacy timed-plan compatibility; current Swarm plans complete their finite cohort" (`src/data/swarmMode.js:45-47`). The bot's per-round budget is 95 s (`src/testing/bots/runner.js:182`, `targetRound * 60 * 95`).
- `design/program/codex/CX-020-round-lines.md` does not exist, so the plan's fallback applies: use `swarmCourse.js` and mark `COPY-PENDING`.

**Contradictions**
- LEAD-QUESTION: "every round has one cast and exactly one twist" vs the shipped table's 15 `null` twists and `swarmCourse.js`'s header, which says `twistId: null` is an honest gap for composition lessons ("the round IS its roster"). Rounds 3 (Hot Potato) and 4 (Mind the Gap) already deliver their names through the dart and the lane, not a `twistId`. Should those rounds gain a redundant twist, or should the audit accept "the cast is the twist" for the composition lessons?
- LEAD-QUESTION: the plan protects rounds 1-5 ("change them only if the bot and the frames prove the round is better") while also requiring every round to have a twist. Rounds 1-5 are 5 of the 15 nulls. Which rule wins for the show route?
- LEAD-QUESTION: the target bands (8-30 openings for rounds 1-10, 20-45 for 20-29) do not match the measured openings (6-12 and 7-19). Is the band counting opening only, live concurrent, or total fielded over the round? State it, because `swarmCastQuota` and the reinforcement stream decide the live number.
- "Round length is 60-150 s": no wall-clock timer exists. The finite cohort ends when the cast is dead; the bot gives each round a 95 s tick budget. The target needs a measured per-round duration from the bot, not a constant.
- The plan references `design/program/codex/CX-020-round-lines.md`; it is absent. Every one-line twist in `swarmCourse.js` is already shipped copy, and only rounds 2-10 have questions. Do not invent new lines; mark any new row `COPY-PENDING`.
- Twist library overlap: `rock_rain` already exists as an event card (`src/data/swarmEvents.js:227`) but has no course round; `well_swing` (`:87`) and `sling_tide` (`:108`) exist and are unused by the course. `hot-potato`, `mind-the-gap`, `only-room-pays`, `magnet-storm`, `mirror-pack`, `well-tide` and `totem-drop` have no mechanic at all. Building all twelve twists is a much bigger job than "rename three rounds".

**Risks and order**
- `src/data/swarmCourse.js`, `src/data/swarmCourseCast.js` and `src/data/swarmTwists.js` are read by the planner, the wave owner, the events seam and four UI modules; any table change is a golden change for rounds 1-9. Land the audit first (no table edits), then one twist per commit with its golden re-record and reason.
- `src/testing/bots/pilotBot.js` is modified in the working tree by another lane; `scripts/bot-run.mjs` and `src/testing/bots/runner.js` are untouched. Run `node scripts/bot-run.mjs --mode=swarm --rounds=1-30` only after the table is stable; 30 rounds is ~48 minutes of sim and cannot share the machine with a capture.
- `SWARM_SPAWN_CAP` is 38 and the hard max 40 (`src/data/swarmMode.js:93`); a 45-hostile round would trip the cap before the plan's "no horde over 45" is even reachable.
- "Each twist observable in the sim log within 10 s": the existing twist tests drive `planWave`/`run:wavePlanned` through the real producers (`test/swarm-course-twists.test.mjs:1-20`); extend those with a 10 s assertion rather than writing a second harness.
