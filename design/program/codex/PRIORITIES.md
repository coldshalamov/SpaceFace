# PRIORITIES: what to finish, in what order (Director, 2026-12-02)

> **Implementation status (2026-12-03):** [`IMPLEMENTATION-STATUS.md`](IMPLEMENTATION-STATUS.md) records
> what is landed, what is measured, and what is still open. Read it before taking work; it is not a
> completion claim.

The owner's bar: "I just want this game to feel professional throughout." A stranger meets the title, the setup
screen, rounds 1 to 5 in the Foundry, the first boss, Run over, and Again. **That route is finished before anything
else is started.** `DIRECTOR-BRIEF.md` says why; this file says the order.

## Two kinds of work, judged two ways

- **Track A: work a number judges.** Frame time, load time, tick time, a rule a test can state. Climb the number:
  record it, change one thing, record it again, keep what moves it. Never loosen the test.
- **Track B: work an eye judges.** A screen, a camera, a light, a motion. Photograph it before, list what must
  survive, change it, photograph it after, and land it only if the after is clearly at least as good
  (DIRECTOR-BRIEF §5c).

The two tracks touch different files and run at the same time.

## Step 0. Reconcile what is already started (do not restart any of it)

| Started in the working tree | What it owes before it lands |
|---|---|
| The Iron Maw's jaw takes any moving body (`capitalBossEncounters.js`, `iron-maw.js`, `masslineImpacts.js`) | Its four kinds of bite match CX-113's table. Check the four values against the table, list any difference, then finish its tests and the strip of a fed boss |
| The Foundry start court, press throats and the start press's ram (`foundryHall.js`, `foundryLevelArchitecture.js`, `foundryArenaPlan.js`, `stepCrusher`) | The first-screen test of CX-181 §1 (move only a piece the test fails) and the ram's three neighbour tests in CX-181 §2 |
| The stored-light bake (CX-181 §4) | Continue at 1,040 × 800 and the 400 ms budget. Do not raise the size |
| **The camera rewrite** (`src/render/camera.js`, `cameraFraming.js`) | It replaced about 700 lines of a camera that worked. It owes the four proofs in CX-019's review: every older camera test passing unedited, the shipped behaviours listed and kept, the offset cap, and a before-and-after strip. **If the strip is not at least as steady, it does not land** |
| Any orphaned edit not listed here | CX-000's triage |

## Track A. The frame and the wait (number-judged)

| # | Plan | Done when |
|---:|---|---|
| A0 | CX-007 bots, CX-006 gate, CX-080 scoreboard, CX-083 zero reds | every number below has a command that prints it |
| A1 | **CX-001** sixty on the laptop: stage 1 (the static room in a handful of draws), then stage 2 (bodies instanced) | the frame budget in CX-001 holds on the owner's laptop, median of three |
| A2 | CX-003 the tick under 8 ms | busy Swarm round 10 and a busy Adventure sector |
| A3 | CX-004 nothing pops or vanishes | `bodiesLate: 0` and `texturesLate: 0` on the Swarm route (LEAD-ANSWERS) |
| A4 | CX-002 the wait | Launch to first control ≤ 5 s after 10 s on the menus (LEAD-ANSWERS) |
| A5 | CX-005 flight response, CX-008 the soak, CX-104 release discipline | their own targets |

## Track B. The first route, in the order a player meets it (eye-judged)

Each row is small and exact unless it says otherwise. Do the small rows first: together they are a day's work and
they remove the most visible faults in the game.

| # | Plan | The work | Size |
|---:|---|---|---|
| B1 | **CX-131** the title | Hold the still: one line in `mainMenu.js`. Stop drawing the hidden live scene. Fix the Swarm card's line | small |
| B2 | **CX-106** the setup screen | Print the stat's number where it prints the word `level`. Reframe the hull so no rack crosses it | small |
| B3 | **CX-138** the HUD | Three faults: the event plate lands on the chain chip; the ship vanishes under the instrument panel; the rail under the powers is too loud. Plus the bench guard | small |
| B4 | **CX-024** Run over | The always-present right panel for a win or an early exit. Again inside 3 s | medium |
| B5 | **CX-181** the Foundry | The first-screen test; the start press bites and the crusher gets a body (§2); the door reveal gets sound and light (§6); the stored light (§3, §4); the tally board (§7) | large |
| B6 | **CX-182** shadows and marks | Step 0 first: lay the shipped pad on the floor and give rocks and wrecks one. Then the outline, then the marks | medium |
| B7 | **CX-018** impact | Five gaps: the struck body bends; a gun-kill's wreck is throwable; `Pile-up N` is certain; scrap flies home at the clear; one `SHIELDS DOWN` | medium |
| B8 | **CX-010** the Line | Build the four measures. Fix the Settings label. Tune two shipped windows only if the number asks | small |
| B9 | **CX-113** the Iron Maw | Finish what is started (step 0) | medium |
| B10 | **CX-019** the camera | The proofs in step 0, then the guard and the two small adds | medium |
| B11 | **CX-106** the first five minutes | Score rounds 1 to 5 with the bot against the plan's table once B5 to B9 are in | medium |
| B12 | **CX-144** the cards | Nothing to build on the screen. Only the choosing rules and their seeded tests | small |
| B13 | CX-015 readability, CX-119 and CX-174 the sound of the route | their own targets, on the route only | medium |

## The line

**Nothing below starts until every row above is done and the owner's seven promises in DIRECTOR-BRIEF §4 hold.**

## Below the line (good plans; they wait)

In this order when the time comes: the rest of the thirty rounds and the bosses (CX-114, CX-113's later sheets,
CX-020, CX-123); the room and the other arenas (CX-012, CX-136, CX-159, CX-026); powers and builds (CX-154, CX-052,
CX-022, CX-045, CX-116); CX-016 towable hazards (built and switched off; see LEAD-ANSWERS); Adventure's opening
(CX-030, CX-145, CX-042); teaching and replay (CX-057, CX-175, CX-025); the web release, phones and controllers
(CX-070, CX-071, CX-140, CX-072); then the long game (CX-031 onward).

A plan below the line that was written before 2026-12-02 may describe as "to build" something that already ships.
Before starting any of them, do its step 1 as an inventory: read the owner files, write what exists into the
receipt, and build only the difference. `LEAD-ANSWERS.md` records fourteen plans where that was the case.
