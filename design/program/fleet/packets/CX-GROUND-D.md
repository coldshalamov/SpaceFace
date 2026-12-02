# CX-GROUND-D: ground the Codex plans in slice D against the real code (read-only on code; plans only)

Seat: DeepSeek. Codex (GPT 6.2 Sol) will execute the plans in `design/program/codex/` to the letter. The lead wrote
them from memory and the docs, so some file paths, numbers and assumptions are guesses. Your job is to make every plan
in your slice **exact against the live code**, so Codex wastes no time rediscovering the repo and never builds on a
wrong assumption.

**Your slice:** `design/program/codex/CX-004-nothing-pops-nothing-vanishes.md`, `design/program/codex/CX-010-the-line-hummingbird-and-wrecking-ball.md`, `design/program/codex/CX-016-towable-hazards-totems.md`, `design/program/codex/CX-022-destination-builds-in-one-run.md`, `design/program/codex/CX-028-enemy-roster-roles.md`, `design/program/codex/CX-034-drones-and-yard-raids.md`, `design/program/codex/CX-040-refining-and-processing.md`, `design/program/codex/CX-046-line-class.md`, `design/program/codex/CX-052-powers-force-made-visible.md`, `design/program/codex/CX-058-settings-that-respect-the-player.md`, `design/program/codex/CX-064-side-modes-finished-or-hidden.md`, `design/program/codex/CX-071-phones.md`, `design/program/codex/CX-077-alien-ecology.md`, `design/program/codex/CX-083-green-suite-zero-reds.md`, `design/program/codex/CX-089-difficulty-as-composition.md`, `design/program/codex/CX-097-lanes-are-fun.md`, `design/program/codex/CX-103-balance-by-bots.md`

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
  `.devshots/codex/CX-GROUND-D.RECEIPT.md`, which lists the plans grounded and every `LEAD-QUESTION`.
- No game boots, no game lock. Headless reads and `node -e` measurements only.
- Commit each plan's appended section by exact path, with the message `CX-GROUND-D: <plan id> grounded`. Never
  stash, reset, amend or rebase.
- Never write the word "demo".
