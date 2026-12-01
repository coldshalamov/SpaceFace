# RED-TESTS-2 — an honest green test suite (lock-free)

Seat: DeepSeek. No game boot, no game lock. The suite is how every other agent knows it broke nothing, so a red suite
hides real breaks.

## Do
1. Run the suite in shards (`node --test --test-concurrency=2 test/<shard>*.test.mjs`, by first letter or by folder).
   The machine is shared, so never run everything at once. Record every red file with its first failure line.
2. Classify each red:
   - (a) the test pins a rule a ruling withdrew (`design/overhaul/00_RULINGS.md`): rewrite it to the NEW rule, with the
     new rule in the assertion message;
   - (b) a harness crash (import path, missing fixture, timeout from a slow setup): fix the harness;
   - (c) a REAL bug the test caught: fix the code, with the test as proof;
   - (d) the test pins a document's wording, a queue's shape or a process step: delete it, per AGENTS.md;
   - (e) too slow (> 60 s): split it.
3. **Never loosen an assertion to make it pass.** Never delete a test that guards behaviour.
4. Commit per class or per file, by exact paths. Message: "RED-TESTS-2: <file> — <class> — <one line>".
5. Write `.devshots/director/marathon/RED-TESTS-2.REPORT.md` as you go:
   - the shard table: before reds, after reds;
   - every red with its class and outcome.
   Rewrite `design/overhaul/15_RED_TESTS.txt` to the reds still open at the end.

## Rules
- `npm run check:sim` exits 0 with the sha256 unchanged. A class-(c) fix that moves it is intended only if you say so
  in the commit and re-record the expected file.
- Shared checkout; never stash, reset, amend or rebase.
- Never write the word "demo".
