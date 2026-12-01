# LEDGER-WALK-1 — walk every owner direction against what actually landed

Seat: Ember (muse, Ember Max). **Report only.** Change no game code, no ledger, no plan. No game run, no lock.

## Why
The owner plays the game live tonight. The lead promised that nothing the owner said gets lost. The freeze checklist
requires walking every row of the owner-directions ledger before the show.

## Read
- `design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md` (every row).
- `design/overhaul/25_FIRST_HOUR_PLAN.md`.
- `design/overhaul/30_SHOW_RUN_SHEET.md`.
- The receipts and reports in `.devshots/director/marathon/`.
- `git log --since=2026-11-29 --format='%h %ad %s' --date=format:'%m-%d %H:%M'`.

## Write `.devshots/director/marathon/LEDGER-WALK-1.REPORT.md`
1. **Top: TONIGHT'S GAPS.** The rows that touch tonight's show and are not fully done, ranked by how much they would hurt
   the show. One line each, with the next concrete step.
2. **One table row per ledger row.** Columns:
   - row id;
   - the owner's ask in under 15 words;
   - status: done / partly / not started / superseded;
   - evidence: a commit hash or a receipt path and line;
   - tonight risk: yes or no, and why in under 12 words;
   - next step, if not done.
3. **Contradictions.** Rows that contradict each other or the run sheet, with both quotes.

Commit only your report, by exact path:
- `git add -- .devshots/director/marathon/LEDGER-WALK-1.REPORT.md`
- then `git commit -m ... -- .devshots/director/marathon/LEDGER-WALK-1.REPORT.md`

Never stash, reset or amend. Never write the word "demo".
