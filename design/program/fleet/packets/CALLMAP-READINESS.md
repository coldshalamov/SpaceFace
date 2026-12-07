# CALLMAP-READINESS (read-only call-site inventory: every loading, readiness and residency decision)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; sim in a Web Worker at a fixed 60 Hz, deterministic; three.js WebGL2 render; DOM/CSS UI). A whole-repo review is in .devshots/codex/deep-review/ (census/*.json traced each concept across the repo; readers/*.json per code chunk). The planners are about to write build briefs that replace many competing versions of the same system with ONE system each. Builders must move every caller in the same change, so they need an exact, complete inventory of call sites. You are the grunt worker who builds that inventory: be exhaustive and exact, not creative.

YOUR CONCEPT: every loading, readiness and residency decision. Start from .devshots/codex/deep-review/census/readiness.json and census/looks.json. Every function that decides "ready to draw", "load now", "prefetch", "precompile", "admit", "resident", "stand-in" or "upgrade later", every queue, wallet, budget and scheduler that gates it, and every per-object readiness flag, including inside src/render/renderer.js and src/render/partsLibrary.js (give line ranges). The target is one readiness owner that prepares every look and compiles every program before a level opens (zero pop-in).

Method: start from the census file named above for the known versions, then use git grep (never grep -r from the repo root; never git log -S) to find EVERY site, including tests (test/, tests/, src/**/*.test.*) and scripts. Read enough around each site to classify it. Count totals and check your count against a second git grep pattern before you finish.

READ-ONLY: change no tracked file. No game boots, browsers or captures.

Write .devshots/codex/deep-review/callmaps/CALLMAP-READINESS.json shaped {"concept", "totals": {...}, "sites": [{"file", "line", "kind", "what", "replaceWith", "firstHour": true|false}], "groups": [{"name", "files", "count", "note"}], "deleteWhenDone": [{"file", "lines", "why"}]} plus a one-page CALLMAP-READINESS.md summary beside it, and a short RECEIPT.md. "replaceWith" names the one-system call that replaces the site (use the census and research/spec-*.md for the target API; if it does not exist yet, describe it in five words). "firstHour" is true when a player meets the code path in the first hour (title, Swarm rounds 1-5 and the first boss, Adventure start to first dock and mission); index/first-hour-files.json lists sim files executed in early fights.

Changes: none (inventory only).
Number: every call site with file:line, classified, plus totals.
Budget: 150 minutes.
