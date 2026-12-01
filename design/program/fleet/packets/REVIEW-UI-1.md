# REVIEW-UI-1 — find and fix the bugs that landed since yesterday (src/ui)

Seat: DeepSeek. **Lock-free:** no game boot, no game lock. About 60 commits landed in the last 24 hours, many from fast
seats, and the owner plays this build live tonight. Your job is to catch what they broke before an audience does.

## Do
1. List the commits: `git log --since="2026-11-30 00:00" --format='%h %ad %s' --date=iso -- src/ui`. Read each
   diff.
2. Hunt for real, provable bugs. Look especially for:
- dead buttons;
- controls unreachable by keyboard or controller;
- text that clips, overlaps or prints an id or a blank;
- layout reads inside per-frame paths (forced reflow);
- listeners never removed (leaks across Again);
- banned words (`npm run check:plain-words`);
- cards or toasts that outlive their moment.

Use `node scripts/ui-bench.mjs --shot=<id>` (seconds, no game boot, no lock) for every visual fix. You cannot see images: describe what the shot should show and check it with the bench's own text/DOM output.
3. For each **confirmed** bug, in this order:
   - write a failing focused test;
   - fix it;
   - run the test and its neighbours;
   - commit (one bug per commit, message "REVIEW-UI-1: <what the player would have seen>").
4. Write `.devshots/director/marathon/REVIEW-UI-1.REPORT.md` **as you go**:
   - every finding, ranked by how much it would hurt tonight;
   - for each finding: fixed with its commit, or not fixed with why and the exact file:line.

## Rules (all review lanes)
- Shared checkout: edit only the files a fix needs; commit each fix by exact paths; never stash, reset, amend or rebase.
- Run FOCUSED tests (the files you touch plus their neighbours). Run a whole suite only in shards with `--test-concurrency=2`: the machine is shared by ~18 agents.
- `npm run check:sim` must exit 0 with the sha256 unchanged (`1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`), unless your fix intentionally changes Adventure. Then re-record the expected file in the same commit and say why.
- The owner plays this build live tonight. A fix that is not provable stays a report line. Never write the word "demo".
