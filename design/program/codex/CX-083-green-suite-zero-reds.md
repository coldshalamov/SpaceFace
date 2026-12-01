# CX-083: An honest green suite. Zero red tests on master, every test meaning something

Chunk: M · Wave 1 · Owners: `test/**`, `design/overhaul/15_RED_TESTS.txt` (stale since 11-23), and RED-TESTS-2's
report (2026-12-01, `.devshots/director/marathon/RED-TESTS-2.REPORT.md`)

## The truth
On 2026-12-01 morning, master had about 37-51 failing test files (from the two external Pro PR reports). RED-TESTS-2
(DeepSeek) is classifying them.

## Build
1. Continue RED-TESTS-2's classification to zero:
   - (a) a withdrawn rule: rewrite the test to the new rule;
   - (b) a harness: fix it;
   - (c) a real bug: fix the code;
   - (d) a doc or process pin: delete it;
   - (e) too slow: split it.
2. **Never loosen an assertion.** Never delete a behaviour guard.
3. **Speed:** the full suite runs sharded in ≤ 8 min on the laptop (`npm run test:fast` tiers exist: `test-tier.mjs`).
   Split the slowest 10 files.
4. **A no-new-reds rule:** CX-006's gate runs the fast tier. A merge that adds a red is blocked.

## Targets
| Target | Measure |
|---|---|
| 0 failing test files on master | the full sharded run |
| The full suite ≤ 8 min, the fast tier ≤ 90 s | `time` |
| `15_RED_TESTS.txt` rewritten to "none open" or deleted | the file |

## Don'ts
- Never `.skip` a failing test to get green.
