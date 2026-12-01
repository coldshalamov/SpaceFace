# CX-090: The ten-minute card. The owner's own checklist, made into a harness Codex can run every day

Chunk: M · Wave 2 · Owners: doc 18 §3 (the ten-minute card: find it with `grep -rn "ten-minute card" design/`), CX-007's
bots, and CX-080's scoreboard

## Why
The bar's item 7: "The owner ticks the ten-minute card five out of five, three sessions running." Codex cannot be the
owner, but it can pre-check every line the card asks that a machine can check, so that when the owner plays, the card
passes.

## Build
1. **Read the card.** For each line, classify it:
   - (M) machine-checkable: write the check;
   - (V) vision-checkable on frames: write the rubric and capture moments;
   - (O) owner-only, the feeling: list it for the owner.
2. **`node scripts/ten-minute-card.mjs`** runs a 10-minute session: Swarm rounds 1-3 with the ordinary persona, then
   Adventure from undock to the first job. It evaluates the (M) lines, captures the (V) moments with Codex's rubric,
   and lists the (O) lines.
3. **A daily report:** `.devshots/converge/TEN_MINUTE_CARD.md`, with each line as PASS, FAIL or OWNER, and the evidence
   or frames.

## Targets
| Target | Measure |
|---|---|
| 100% of (M) lines have a check | the coverage table |
| The card harness runs in ≤ 15 min | `time` |
| The daily report exists while Codex works | the files |

## Don'ts
- Never mark an (O) line as passed.
