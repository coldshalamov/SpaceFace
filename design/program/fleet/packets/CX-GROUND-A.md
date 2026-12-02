# CX-GROUND-A: ground the Codex plans in slice A against the real code (read-only on code; plans only)

Seat: DeepSeek. Codex (GPT 6.2 Sol) will execute the plans in `design/program/codex/` to the letter. The lead wrote
them from memory and the docs, so some file paths, numbers and assumptions are guesses. Your job is to make every plan
in your slice **exact against the live code**, so Codex wastes no time rediscovering the repo and never builds on a
wrong assumption.

**Your slice:** `design/program/codex/CX-001-sixty-on-the-laptop.md`, `design/program/codex/CX-007-player-bots.md`, `design/program/codex/CX-013-the-tumble-and-the-tumbler-gun.md`, `design/program/codex/CX-019-the-camera-never-loses-the-fight.md`, `design/program/codex/CX-025-daily-seed-and-run-card.md`, `design/program/codex/CX-031-road-cast-and-towns.md`, `design/program/codex/CX-037-economy-that-adds-up.md`, `design/program/codex/CX-043-the-chart-and-navigation.md`, `design/program/codex/CX-049-salvage-and-wrecks.md`, `design/program/codex/CX-055-one-finish-every-screen.md`, `design/program/codex/CX-061-radio-and-barks.md`, `design/program/codex/CX-067-ui-sound.md`, `design/program/codex/CX-074-high-preset-earns-its-name.md`, `design/program/codex/CX-080-the-convergence-loop.md`, `design/program/codex/CX-086-ships-move-like-machines.md`, `design/program/codex/CX-092-gun-families-complete.md`, `design/program/codex/CX-100-the-stage-one-acceptance.md`, `design/program/codex/CX-106-the-first-five-minutes-scored.md`

## For each plan in your slice
1. Read the plan fully. Then read the code it names, and find the code it should name but does not (grep, the module
   map `docs/MODULE_MAP.md`, nearby `AGENTS.md` files).
2. Append ONE section at the end of the plan, `## Grounding (DeepSeek, 2026-12-01 night)`, containing:
   - **Owners, exact:** the real files and functions (path:line) for each step, replacing guesses ("grep X") with
     facts;
   - **What already exists:** partial implementations, tests, data and flags that already do part of the plan, so
     Codex extends instead of duplicating;
   - **Current numbers:** measurable facts the plan's targets depend on, measured headlessly where possible (e.g. the
     gun family DPS and impulse from data, round counts, asset counts, the existing budget values);
   - **Contradictions:** anything in the plan that conflicts with the code, the rulings (`design/overhaul/00_RULINGS.md`)
     or another plan. State both sides and do not resolve them. Mark them `LEAD-QUESTION:` for the lead;
   - **Risks and order:** what must land first and which files collide with other plans.
3. **Do not change the plan's existing text.** Never rewrite its creative calls, targets or copy. Append only.

## Rules
- Do not edit any code, test, script, data or asset. Your only output is the appended sections, plus your receipt
  `.devshots/codex/CX-GROUND-A.RECEIPT.md`, which lists the plans grounded and every `LEAD-QUESTION`.
- No game boots, no game lock. Headless reads and `node -e` measurements only.
- Commit each plan's appended section by exact path, with the message `CX-GROUND-A: <plan id> grounded`. Never
  stash, reset, amend or rebase.
- Never write the word "demo".
