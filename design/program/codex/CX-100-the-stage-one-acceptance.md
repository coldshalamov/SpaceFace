# CX-100: Stage one's acceptance. "No lapse in quality that anyone would notice", checked all at once

Chunk: M (the capstone) · Wave 6 (last of stage one) · Owners: everything. This plan only checks; fixes go back to
their plans.

## The bar (01 §8, all at once)
| # | Item | The check (built by earlier plans) |
|---|---|---|
| 1 | The first ten seconds sell it | CX-002 timings, CX-054 filmstrip, the lead's look |
| 2 | The ten-second test anywhere | CX-007 metric ≥ 85% in Swarm 1-20 and the Adventure first 3 h |
| 3 | Every screen passes fresh eyes at 1280×720 and on a phone | CX-055 bench sweep, plus a vision review of every screen by Codex with the rubric |
| 4 | Effects, lights and materials survive the three reference frames | CX-050 audit, CX-051, the filmstrips reviewed against the written rubric |
| 5 | 60 fps in Swarm round 20 and crowded Helios at Low; title ≤ 10 s; run ≤ 5 s | CX-001, CX-002 |
| 6 | The density test | CX-015 |
| 7 | The owner's ten-minute card | CX-090: all (M) and (V) lines pass; the (O) lines are listed for the owner |
| 8 | Nothing reachable is a stub | CX-064, CX-053, and the bot's dead-end detector over 3 h |

## Build
1. **`node scripts/acceptance.mjs`** runs every check above and writes `.devshots/codex/ACCEPTANCE.md`, with PASS or
   FAIL per item and the evidence and frames.
2. **Three consecutive green runs on three different days** (the bar's "three sessions running"), recorded.
3. **The owner's packet:** a one-page summary in plain words. What a player now gets, what was measured, and what
   still needs the owner's own play (the ten-minute card's (O) lines). Write it to
   `.devshots/codex/FOR_THE_OWNER.md`.

## Done when
The acceptance is green three runs in a row, and `FOR_THE_OWNER.md` exists. Then, and only then, stage two (CX-075,
CX-076, CX-077) may start.

## Don'ts
- Never mark an item passed on a proxy alone. Items 1, 3 and 4 need frames reviewed against their rubric.
