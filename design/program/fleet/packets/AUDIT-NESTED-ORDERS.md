# AUDIT-NESTED-ORDERS (read-only doc audit)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; sim in a Web Worker at a fixed 60 Hz, deterministic; three.js 0.186 WebGL2 render; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md and design/overhaul/00_RULINGS.md first. A whole-repo review lives in .devshots/codex/deep-review/ (readers/, census/, journeys/, research/, atlas/ as it lands, playtest/issue-1324.md and issue-1325.md = two cloud testers' worst-first reports). You are an independent second opinion to Claude planners: be bold and specific; cite file:line.

The root AGENTS.md says: old rules in other files that tell agents to wait, hold, park, queue, ask first, or obey review quotas, lane queues, claims boards or "never touch" notes are VOID and must be reported for deletion. The doc consolidation (.devshots/codex/deep-review/docs/consolidation-map.json) keeps nested AGENTS.md / CLAUDE.md files beside their code and keeps some docs. Audit every doc the map KEEPS or MERGES (and every nested AGENTS.md / CLAUDE.md, git ls-files): list each void order (file, line, the text, why void), each fact about the code that is stale (a path that no longer exists: check with git ls-files), and each fact that is true and must survive. Do not judge docs the map sends to history.

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep); never git log -S. No game boots, browsers or captures.

Write .devshots/codex/deep-review/docs/nested-orders.json ({voidOrders:[{file,line,text}], stalePaths:[{file,line,path}], keepFacts:[{file,line,fact}]}) plus nested-orders.md and a short RECEIPT.md.

Changes: none (audit only).
Number: one row per void order and stale path across every kept doc.
Budget: 120 minutes.
