# CX-CONSISTENCY-1: make the Codex library consistent with itself (plans only; resolve by the library's own rules)

Seat: DeepSeek. Run this after the CX-GROUND-A..F lanes. The Codex library (`design/program/codex/`) has about 150
documents written fast in one evening. Some contradict each other. One was already found and fixed: the tier-1 nodes'
round in CX-158 against CX-106. Codex executes "to the letter", so every contradiction becomes a bug.

## Do
1. Read every document in `design/program/codex/` (the plans, the "decided" sheets CX-113 to CX-158, COPY.md,
   TASTE-RULES.md, PRIORITIES.md, DEFINITION-OF-DONE.md, GOLDEN-FRAMES.md). Build a table of every concrete fact:
   - numbers;
   - round contents;
   - names;
   - availability by round;
   - prices;
   - copy lines;
   - which plan owns which files.
2. Find contradictions, where the same fact has two values or two plans claim one behaviour differently.
3. **Resolve each by the library's own rules, in this order:**
   - a ruling (`design/overhaul/00_RULINGS.md`) wins;
   - a "decided" sheet (CX-113 to CX-158) wins over a plan (CX-000 says so);
   - COPY.md wins on words;
   - a later wave wins on its own files;
   - the show route wins over the rest.

   Edit the losing document so it matches the winner. Add a one-line note at its end:
   `Consistency (2026-12-01 night): <fact> now matches <winner> (<rule>).`
4. If no rule decides it, do not choose. Append `LEAD-QUESTION:` with both sides to the end of both documents, and list
   it in your receipt.

## Rules
- Edit only documents in `design/program/codex/`. No code, data or tests.
- Never change a creative call that is not in conflict.
- Commit per resolved contradiction, by exact paths, with the message `CX-CONSISTENCY-1: <fact>`.
- Receipt: `.devshots/codex/CX-CONSISTENCY-1.RECEIPT.md`, holding every contradiction found, its resolution or its
  LEAD-QUESTION.
- Never write the word "demo".
