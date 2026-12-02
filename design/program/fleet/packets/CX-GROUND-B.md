# CX-GROUND-B: ground the Codex plans in slice B against the real code (read-only on code; plans only)

Seat: DeepSeek. Codex (GPT 6.2 Sol) will execute the plans in `design/program/codex/` to the letter. The lead wrote
them from memory and the docs, so some file paths, numbers and assumptions are guesses. Your job is to make every plan
in your slice **exact against the live code**, so Codex wastes no time rediscovering the repo and never builds on a
wrong assumption.

**Your slice:** `design/program/codex/CX-002-ten-seconds-to-title.md`, `design/program/codex/CX-008-long-session-soak.md`, `design/program/codex/CX-014-gravity-wells-black-holes-planets.md`, `design/program/codex/CX-020-thirty-composed-rounds.md`, `design/program/codex/CX-026-swarm-arenas.md`, `design/program/codex/CX-032-mining-laser-and-rover.md`, `design/program/codex/CX-038-the-world-remembers.md`, `design/program/codex/CX-044-comms-hail-threaten-bribe.md`, `design/program/codex/CX-050-three-reference-frames.md`, `design/program/codex/CX-056-the-one-voice.md`, `design/program/codex/CX-062-the-war-front.md`, `design/program/codex/CX-068-madame-kiln-hosts-the-pit.md`, `design/program/codex/CX-075-the-signature-minute.md`, `design/program/codex/CX-081-one-system-per-idea.md`, `design/program/codex/CX-087-rocks-and-fields.md`, `design/program/codex/CX-093-pickups-glow-from-within.md`, `design/program/codex/CX-101-the-world-at-scale.md`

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
  `.devshots/codex/CX-GROUND-B.RECEIPT.md`, which lists the plans grounded and every `LEAD-QUESTION`.
- No game boots, no game lock. Headless reads and `node -e` measurements only.
- Commit each plan's appended section by exact path, with the message `CX-GROUND-B: <plan id> grounded`. Never
  stash, reset, amend or rebase.
- Never write the word "demo".
