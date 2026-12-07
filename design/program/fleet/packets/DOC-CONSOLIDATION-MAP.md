# DOC-CONSOLIDATION-MAP (read-only map for the doc consolidation)

The repo SpaceFace has about 1,780 tracked markdown files with about 2,100 plans in them. They will be consolidated into ONE doc system: (a) system docs, one per game system, describing how it works today and its rules; (b) one set of repo maps (orientation, module map, task router); (c) plans, split into plans/first-hour/ and plans/extension/ (these will be rewritten from a new planning pass, so old plan documents become history); (d) everything else (retired packets, handoffs, reviews, old boards, superseded plans, measurement reports) leaves the working tree and lives in git history.

Inputs: .devshots/codex/deep-review/docs/inv-*.json (one inventory per group: every doc classified, its plans with status and first-hour flag, a suggested home), .devshots/codex/deep-review/docs/doc-references.json (what code, tests and entry docs point at each doc; code references BREAK if a doc moves), .devshots/codex/deep-review/docs/doc-groups.json, AGENTS.md, docs/ORIENTATION.md, docs/MODULE_MAP.md, docs/TASK_ROUTER.md.

Write the consolidation map: the target tree (folders and the list of system docs it will hold, named by game system), and for EVERY tracked .md file one row: {path, kind, action: keep | merge-into <target> | move-to <target> | history (delete from tree), reason, referencedByCode: [paths that must be edited in the same change]}. Rules: a doc that code or tests read stays or the reader is edited in the same change; nested AGENTS.md files stay beside the code they govern; design/overhaul/00_RULINGS.md and 01_THE_GAME.md stay; facts about the code that are still true are merged into the system doc for that system, never lost. Also list the facts worth keeping from history-bound docs (one line each, with the target system doc).

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep). No game boots.

Write .devshots/codex/deep-review/docs/consolidation-map.json, a one-page consolidation-map.md beside it, and a short RECEIPT.md.

Changes: none (map only).
Number: one row per tracked .md file plus the target tree.
Budget: 150 minutes.
