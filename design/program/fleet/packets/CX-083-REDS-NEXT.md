# CX-083 — Fix the next actionable stability checks

Base `07af5b793e`, master, shared checkout. Read the current CX-083 plan, the CX-083 receipt and the first relevant entries in `design/overhaul/15_RED_TESTS.txt`. Pick up to two failures that can be reproduced and fixed with a small isolated Node test. Prioritize a real stability defect.

Make candidate edits as a unified patch in the runner receipt only. Include the exact failing check and the invariant the patch protects. Do not edit production, tests, the red ledger, Git index, or any other lane's files. No game, browser, full suite, benchmarks, archive/search of Git history, additional agents, or commits. If the next defect requires a game run, explain the precise check and move to one small lock-free defect. Do not rerun previously classified failures merely to refresh the count.
