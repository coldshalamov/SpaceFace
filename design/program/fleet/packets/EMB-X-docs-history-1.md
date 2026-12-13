# EMB-X-docs-history-1 · Delete history doc folders nobody should read any more (slice 1)

Budget: 60 minutes
Changes: deletes whole history folders under design/program and design/ listed below, plus the few lines in code/tests/scripts that point at them
Number: about 300 tracked history files gone; zero code readers left pointing at deleted paths

## Why

Agents grep into months-old plans and rebuild dead designs. The repo has ~2,967 markdown files; about 450 are live. Master is
pushed (e8dca149a56), so git history keeps everything deleted here.

## Folders for this slice (delete each whole folder)

design/program/waste, design/program/opening-experience-2026-10-27, design/program/velocity,
design/program/experience-commissions, design/program/receipts, design/spec3, design/program/living-world, design/spec2,
design/incubator, design/program/fleet/drafts, design/program/vm-results, design/program/atlas, design/program/world-depth-2026-10-02

## How (crash-safe, one folder at a time, never in parallel)

For each folder, in the order above:
1. `git status --porcelain -- <folder>` — if anything in it is modified or untracked by someone else, skip that file.
2. `git grep -l "<folder>" -- src scripts test package.json` lists readers. For each reader:
   - a comment or doc link in src/ or scripts/: delete the reference or the sentence that cites it;
   - a test or check script that only asserts a document's wording or existence: delete that assertion (or the whole test file
     if that is all it does) — AGENTS.md allows deleting tests that pin a document's wording;
   - a script that reads data from that folder to do real work: STOP for that folder, leave it, and name it in your receipt.
3. `git rm -r -q -- <folder>` then commit by exact paths, at most 150 paths per commit:
   `git commit -m "Delete history docs: <folder> [fh2:x-docs-history-1]" -- <folder> <reader files you edited>`.
   Never `git add -A`, never `commit -a`, never `git reset/restore/checkout/stash/clean`.
4. Run any test file you edited: `node scripts/test-kit/own-tree.mjs --own=<that file> -- node --test <that file>`.

Do not touch: AGENTS.md files, docs/, design/overhaul/, design/program/engine/, design/program/fleet/packets/,
design/program/INFERENCE_IDEAS.md, design/program/NOW.md, plans/, anything under src/ beyond comment lines.
