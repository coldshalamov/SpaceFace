# DOC-REFS-MAP (read-only map for the doc consolidation)

The repo SpaceFace has about 1,850 tracked markdown files. They will be consolidated into one set of system docs, one set of repo maps and one set of plans; history goes to git. Before anything moves we need to know what points at each document.

Build the reference map. Use `git ls-files '*.md'` for the list. Use `git grep` (never grep -r from the repo root; never git log -S) to find every reference to a .md path from: (1) code and tests (src/, test/, tests/, scripts/, tools/, package.json, .github/), which would BREAK if the doc moved; (2) the entry docs (AGENTS.md, CLAUDE.md, README.md, every nested AGENTS.md, docs/ORIENTATION.md, docs/TASK_ROUTER.md, docs/MODULE_MAP.md, build_map.md, design/overhaul/README.md); (3) other docs (count only). Also list every nested AGENTS.md / CLAUDE.md and what folder it governs.

Write .devshots/codex/deep-review/docs/doc-references.json shaped {"codeRefs": [{"doc", "from", "line"}], "entryRefs": [{"doc", "from"}], "docInbound": {"<doc>": count}, "nestedAgents": [{"file", "governs"}], "orphans": ["docs nothing links to"]} and a one-page summary doc-references.md beside it, plus a short RECEIPT.md.

READ-ONLY: change no tracked file. No game boots.

Changes: none (map only).
Number: one JSON map covering every tracked .md file.
Budget: 90 minutes.
