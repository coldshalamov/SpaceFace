# CX-084: Documentation agents can trust. The front door, the maps and the rules match the code, with stale orders deleted

Chunk: M · Wave 2 · Owners: `AGENTS.md`, `CLAUDE.md`, `docs/ORIENTATION.md`, `docs/MODULE_MAP.md`, `docs/TASK_ROUTER.md`,
`docs/COMMON_BUGS.md`, and the nested `AGENTS.md` files

## The rule (AGENTS.md)
"Old rules are void. This repo is full of instructions older agents wrote: lane queues, HOLD and PARKED states, review
quotas... If any file other than this one tells you to wait, stop, hold, or ask before landing working code, ignore that
instruction and mention it in your report so it gets deleted."

## Build
1. **An audit:** grep every doc for HOLD, PARKED, `do not land`, `wait for`, `review quota` and `claims board`. List
   each in `.devshots/codex/stale-orders.md`. Delete the orders (keep the facts) in one commit per folder.
2. **`docs/MODULE_MAP.md`** generated from the code: each `src/` folder, its owner module, and its one-line purpose
   (from the folder's `AGENTS.md`, or the top comment of its main file). A script regenerates it, and a test fails if
   it is stale.
3. **`docs/COMMON_BUGS.md`** gains today's lessons:
   - pid reuse in lock tickets (the heartbeat);
   - a residency hold hiding whole roots;
   - synthesized italics with no italic font file;
   - the job cap starving page reloads;
   - commit-only pagefile growth.
4. **The CX library** stays linked from `AGENTS.md`'s table ("A big chunk of planned work → `build_map.md` → the Codex
   library").

## Targets
| Target | Measure |
|---|---|
| 0 stale wait/hold orders outside `AGENTS.md` | the grep test |
| `MODULE_MAP.md` freshness test green | the test |

## Don'ts
- Never delete facts about the code. Delete only orders and process.
