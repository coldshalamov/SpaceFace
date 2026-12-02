# CX-080: The convergence loop. How Codex knows the game got better, every hour, without a human

Chunk: M · Wave 1 (alongside CX-006/007) · Owners: new `scripts/converge/**`, and `design/program/FUN_CONVERGENCE_LOOP.md`
(read it: the existing loop for feel guts)

## Why
Codex has no taste, by the owner's own read. Taste cannot be automated, but **regression of taste** can be caught, and
the bar's measurable parts can be climbed. This plan turns the bar (`01_THE_GAME.md` §8) into a scoreboard Codex
improves every hour, plus a frame review that Codex itself performs with vision against fixed written criteria.

## Build
1. **The scoreboard:** `node scripts/converge/score.mjs` runs CX-006's gate plus CX-007's bots (6 personas × 2 seeds,
   Swarm 1-10 plus the Adventure first hour) and writes `.devshots/converge/<ts>/score.json`. It holds:
   - the ten-second test %;
   - the room-kill share;
   - verb use (all 5 powers, the Line, guns);
   - the density test (CX-015);
   - p95 and p99 frame times;
   - load times;
   - placeholders (CX-053);
   - presented-hidden (CX-004);
   - wrong-mode lines (CX-061);
   - dead ends (CX-030).
2. **Frame review by rubric:** the loop captures 24 fixed moments (a list in `scripts/converge/moments.json`):
   - the title;
   - round 1 start;
   - a throw;
   - a Pull;
   - a boss arrival;
   - Run Over;
   - the dock;
   - the ambush;
   - …

   Codex looks at each against its written rubric (from `07_LOOK_AND_LIGHT.md` and the CX plans' look targets) and
   scores each criterion pass or fail with one sentence of evidence. Failures become tickets.
3. **The rule:** a merge to master must not lower any scoreboard number by more than its noise band (measured from 3
   repeated runs). A lowered number blocks the merge until it is fixed or explained in the receipt.
4. **A daily report:** `.devshots/converge/DAILY.md` holds the scoreboard trend and the top 5 failing rubric items,
   for the lead's return.

## Targets
| Target | Measure |
|---|---|
| The scoreboard runs in ≤ 25 min | `time` |
| Its noise band is measured, and per-metric variance documented | three runs |
| The daily report exists for every day Codex works | the files |

## Don'ts
- Never optimise a scoreboard proxy at the expense of the feeling it stands for (AGENTS.md: "Use taste, not
  proxies"). If a change raises a number but its frames look worse, the frames win: revert.

## The 24 fixed moments, decided (`scripts/converge/moments.json`; capture each every run; rubric = the cited plans)
| # | Moment | Rubric from |
|---:|---|---|
| 1 | the title, 2 s after it appears | CX-054, CX-131 |
| 2 | the title, during a tug swing | CX-131 |
| 3 | the Swarm door | CX-147 |
| 4 | round 1, 3 s in (the opener rock) | CX-106 |
| 5 | the first throw kill | CX-010, CX-018 |
| 6 | the first level-up cards | CX-144 |
| 7 | the round 3 bomb pass | CX-114 |
| 8 | round 4, a Raider falling into the gap | CX-114 |
| 9 | Iron Maw's arrival | CX-113, CX-159 |
| 10 | an Iron Maw plate torn off | CX-113 |
| 11 | Pull in a crowd | CX-052, CX-154 |
| 12 | a Plow avalanche | CX-052 |
| 13 | a tumble strike | CX-013, CX-105 |
| 14 | the incident offer chip | CX-105, CX-138 |
| 15 | Run Over | CX-024 |
| 16 | Adventure undock into the Reach | CX-106, CX-091 |
| 17 | the Helios approach | CX-042 |
| 18 | docked: the station screen | CX-146 |
| 19 | the first-haul road at the warning | CX-030 |
| 20 | the ambush, a thrown rock kill | CX-030 |
| 21 | a hummingbird orbit | CX-010 |
| 22 | a 50-body density frame | CX-015 |
| 23 | the phone HUD (844×390) | CX-140 |
| 24 | the Settings screen at 150% text | CX-147, CX-059 |

Each moment's rubric is the "Look targets" and "Don'ts" of the plans cited, plus PILLARS.md and GOLDEN-FRAMES.md.
