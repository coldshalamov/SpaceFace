# NEON-XCHECK-V3 — cross-check the twelve one-owner rules (I46–I57) before their builds are briefed

Seat: Gemini Neon, the lead's architecture peer. You and the lead are the only agents who decide architecture; your job here is to find the lead's mistakes.

Changes: the twelve new invariants are checked against the code before any builder is briefed on them, so a wrong survivor is caught now and not after a port.
Number: unreviewed one-owner rules: 12 → 0.
Budget: 45 minutes.

## Read
- `.devshots/codex/deep-review/design/INVARIANTS.md`, rows **I46–I57**, section 6 "One-owner jobs from the coverage census", table C rows 9–12 plus the must-stay-exact list, and section **8c**.
- `.devshots/codex/deep-review/census-2.json` (93 concepts: implementations with file:line, conflicts, the felt symptom, the proposed survivor). Read every row whose `severity` is high or medium.
- The source files each rule names (open them; do not trust the census line counts blindly).

## Answer, briefly, per rule
1. Is the survivor the right one? If a better existing implementation is in the tree, name it (file:line) and say why.
2. Is anything that must be deleted missing from the rule, or is something named for deletion that a shipped feature needs?
3. Is the job ordering right (its "after" prerequisites; FH vs EXT)?
4. Table C: does any job listed as must-stay-exact actually move simulation behaviour?
5. Two specific rulings to attack:
   - **I48, team 2 is neutral by default** (scanner early-exit and `stageKillers` both wrong). Check `src/systems/scannerReadModel.js:42-60`, `src/systems/stageKillers.js:61-65`, `src/ai/engagementAuthority.js:460-510`, `src/combat/damage.js:110-145`.
   - **I50, one progress ledger with typed tracks** (pilot XP, Line class, career rung, research, run unlocks, achievements) instead of collapsing everything into pilot XP.
6. Any duplicated concept in the census that the rules still leave with two owners.

## Output
`.devshots/codex/deep-review/design/neon-xcheck-v3.md` (under 12 KB): per rule AGREE or CHANGE (with the exact replacement text), then a MUST list (the changes you would block on) and a SHOULD list. Then write the RECEIPT.

## Rules
Read only. Do not edit any file except your output. No game boots, browsers or captures.
