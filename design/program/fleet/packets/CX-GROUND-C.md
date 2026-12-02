# CX-GROUND-C: ground the Codex plans in slice C against the real code (read-only on code; plans only)

Seat: DeepSeek. Codex (GPT 6.2 Sol) will execute the plans in `design/program/codex/` to the letter. The lead wrote
them from memory and the docs, so some file paths, numbers and assumptions are guesses. Your job is to make every plan
in your slice **exact against the live code**, so Codex wastes no time rediscovering the repo and never builds on a
wrong assumption.

**Your slice:** `design/program/codex/CX-003-finish-sim-hotpath.md`, `design/program/codex/CX-009-never-crash-never-lose-progress.md`, `design/program/codex/CX-015-readable-at-any-density.md`, `design/program/codex/CX-021-six-bosses.md`, `design/program/codex/CX-027-swarm-between-runs.md`, `design/program/codex/CX-033-asteroid-build-puzzle.md`, `design/program/codex/CX-039-ghost-stealth.md`, `design/program/codex/CX-045-pilot-tree-specialise-or-stay-ordinary.md`, `design/program/codex/CX-051-one-effects-language.md`, `design/program/codex/CX-057-teach-by-play.md`, `design/program/codex/CX-063-faction-identities.md`, `design/program/codex/CX-070-web-release.md`, `design/program/codex/CX-076-the-weight-expansion.md`, `design/program/codex/CX-082-owner-performance-overlay.md`, `design/program/codex/CX-088-region-skies.md`, `design/program/codex/CX-094-the-shipyard.md`, `design/program/codex/CX-102-store-ready-desktop-build.md`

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
  `.devshots/codex/CX-GROUND-C.RECEIPT.md`, which lists the plans grounded and every `LEAD-QUESTION`.
- No game boots, no game lock. Headless reads and `node -e` measurements only.
- Commit each plan's appended section by exact path, with the message `CX-GROUND-C: <plan id> grounded`. Never
  stash, reset, amend or rebase.
- Never write the word "demo".
