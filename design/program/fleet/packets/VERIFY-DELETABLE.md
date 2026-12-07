# VERIFY-DELETABLE (read-only deletion audit)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; sim in a Web Worker at a fixed 60 Hz, deterministic; three.js 0.186 WebGL2 render; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md and design/overhaul/00_RULINGS.md first. A whole-repo review lives in .devshots/codex/deep-review/ (readers/, census/, journeys/, research/, atlas/ as it lands, playtest/issue-1324.md and issue-1325.md = two cloud testers' worst-first reports). You are an independent second opinion to Claude planners: be bold and specific; cite file:line.

.devshots/codex/deep-review/index/deletable.json lists code the readers believe is dead or deletable (unreachable modules, dead exports, off-by-default paths, scaffolding inside the shipping game, a dead music system, a permanently zeroed camera-shake pipeline, and more). Verify EVERY candidate: git grep for static imports, dynamic import() strings, string-keyed registries, worker entry points, tests, scripts, package.json, electron/ and index.html references. For each: verdict (delete now | delete with its callers moved: list them | keep: why), the exact files and line ranges, the tests that must be deleted or rewritten with it, and the risk. Then group the safe deletions into batches whose files do not overlap, largest first, each with the fast checks that prove it (node --test files, npm run -s check:sim, node scripts/engine/behaviour-lock.mjs check --jobs=2).

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep); never git log -S. No game boots, browsers or captures.

Write .devshots/codex/deep-review/research/deletable-verified.json ({candidates:[{path, lines, verdict, callers, tests, risk}], batches:[{id, files, lines, checks}]}) plus deletable-verified.md and a short RECEIPT.md.

Changes: none (research only).
Number: a verdict for every candidate in deletable.json and the batches.
Budget: 150 minutes.
