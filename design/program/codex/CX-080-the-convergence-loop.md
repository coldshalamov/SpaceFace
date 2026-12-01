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
