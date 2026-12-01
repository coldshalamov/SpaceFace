# CX-099: The job board. Every job is a physical verb, eight kinds, so the work itself is fun

Chunk: D/F · Wave 4 · Owners: the job and mission systems, the station Jobs tab (`Jobs: 14 open · best pays 3,150 cr`),
and the encounter system

## The lead's call: eight job kinds (each uses the fight's verbs)
| Kind | The verb | Example |
|---|---|---|
| **Haul** | fly and defend cargo | deliver 6 t of ore to Ceres through the ambush lane |
| **Tow** | the Line on a heavy body | tow a derelict hull to the salvage yard |
| **Escort** | protect a hauler | keep a Guild freighter above 50% hull for one lane |
| **Clear** | combat | clear a Red Wake nest of 3 kinds |
| **Salvage** | crack wrecks (CX-049) | recover 3 black boxes from a wreck field |
| **Sabotage** | the Ghost (CX-039) | plant a charge on a reactor, then leave undetected (or loud) |
| **Survey** | mining (CX-032) | rover-scan 2 asteroids for crystal |
| **Race** | flight skill | courier a package through a rock field in 90 s |

Every job has a physical failure that mutates rather than fails: cargo lost means partial pay plus the cargo floating
there to recover. No fail flags.

## Build
1. The eight kinds as data on the one job system, each with a generator (seeded) and a completion predicate (tested).
2. **The board:**
   - shows 6-14 jobs with a mix of at least 4 kinds;
   - pay scales with CX-037's curve;
   - one "obvious" first job for new players (the run sheet's "take the first job", kept).
3. **Job briefs:** one line each, from templates in `CX-099-briefs.md` (the lead's) or `COPY-PENDING`.

## Targets
| Target | Measure |
|---|---|
| Each kind is completable by the bot, and its mutation-on-failure path is tested | the tests and the bot |
| The board offers at least 4 kinds at every station on the first-hour map | a test |

## Don'ts
- No fetch quests without a physical verb. No timers that fail a job outright.
