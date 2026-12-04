# Delete the dead src files the engine inventory found

DeepSeek. Read AGENTS.md first; its rules are mandatory (shared checkout: edit only the files this job needs, never run tree-wide git reset/restore/checkout/stash/clean, never git rm or restore paths you did not edit, never push, commit only by exact paths with `git add -- <paths> && git commit -m "..." -- <paths>` and check `git diff --cached --stat` first). NO game boots, probes, captures or play scripts in this job: verify with focused `node --test`, `node --check`, `npm run -s test:fast` and `npm run -s check:sim` (must report deterministic true with the hash unchanged). Write your receipt (what changed, the numbers, commit hashes) to the fleet run folder.

`node scripts/engine/inventory.mjs` regenerates `design/program/engine/inventory.json`. Files with `reach: "dead"` (89 today) are not reachable from any real entry point: src/main.js, index.html, the workers, and the lab pages.
1. List them with their importers and the tests that reference them (`grep -rl <basename> test scripts`).
2. Delete every dead file that only dead files or nothing import.
   - A test that exists only to test a dead file goes with it.
   - A file a live script or test needs is NOT dead. Leave it and note why in the receipt.
3. Re-run the inventory. Commit in batches of about 20 files per commit with an exact path list.
Changes: deletions under src/ plus the tests that only covered them.
Number: dead files 89 → as close to 0 as is safe, reported before and after from inventory.mjs. test:fast and check:sim stay green.
Budget: 2 hours.
