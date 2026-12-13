# EMB-X-docs-history-2 · Delete history doc folders nobody should read any more (slice 2)

Budget: 60 minutes
Changes: deletes whole history folders listed below, plus the few lines in code/tests/scripts/plans that point at them
Number: about 120 tracked history files gone; zero code readers left pointing at deleted paths

## Why

Slice 1 (your receipt .devshots/fleet/runs/EMB-X-docs-history-1.ember11b.2026-12-13T09-23-56/RECEIPT.md) removed ~300 files and
worked well. Agents still grep into months-old plans and rebuild dead designs. Master is pushed: git history keeps everything.

## Folders for this slice (delete each whole folder, in this order)

design/frontend/review, design/depth-program/research, design/inference-workflows/workflows, design/vision/research,
design/lab/baseline, design/program/jules, design/research/game-quality-study, design/frontend/lamina-integrity,
design/program/codex, design/program/strategic-chaos, design/incubator/microevent_library, design/program/living-world

For design/program/living-world: your slice-1 receipt found live readers (scripts/living-world.mjs,
scripts/lib/livingWorldPlan.mjs and a test). If those scripts only plan or report from the docs and no game code, npm script
or CI workflow runs them for a player-facing purpose, delete the scripts and their test with the folder; otherwise skip it and
say why.

Also from your slice-1 Wonky list: point scripts/publish-vm-lane.mjs at .devshots/vm-results (ignored, not tracked) so the
deleted vm-results folder never comes back; and fix the plans/first-hour/design/performance-review-handoff.md lines that cite
the deleted lane1-prod-bench table (say it lives in git history at its last commit).

## How (crash-safe: one folder at a time, never in parallel)

Same method as slice 1: `git status --porcelain -- <folder>` first (skip files others have modified), `git grep -l` readers in
src scripts test package.json .github plans docs, clean comment/doc links, delete tests that only pin a document's wording,
stop on any script that reads the folder's data for real work. `git rm -r -q -- <folder>`, commit by exact paths, at most 150
paths per commit: `git commit -m "Delete history docs: <folder> [fh2:x-docs-history-2]" -- <paths>`. Run any test you edited
through own-tree. Never `git add -A`, `commit -a`, reset, restore, checkout, stash, clean, merge, pull, rebase.

Do not touch: AGENTS.md files, design/overhaul/, design/program/engine/, design/program/fleet/, design/visual-assets/ (art
sources), design/program/INFERENCE_IDEAS.md, anything under src/ beyond comment lines.
