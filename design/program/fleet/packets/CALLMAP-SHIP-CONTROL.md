# CALLMAP-SHIP-CONTROL (read-only call-site inventory: every writer of ship control)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; sim in a Web Worker at a fixed 60 Hz, deterministic; three.js WebGL2 render; DOM/CSS UI). A whole-repo review is in .devshots/codex/deep-review/ (census/*.json traced each concept across the repo; readers/*.json per code chunk). The planners are about to write build briefs that replace many competing versions of the same system with ONE system each. Builders must move every caller in the same change, so they need an exact, complete inventory of call sites. You are the grunt worker who builds that inventory: be exhaustive and exact, not creative.

YOUR CONCEPT: every writer of ship control. Start from .devshots/codex/deep-review/census/ship-control.json and census/flight-model.json. Every assignment to entity.data.intent (or its fields), every call of writePhysicsControl, every direct write of thrust, turn, angular velocity, velocity, heading or target on a ship, and every place that picks a propulsion model. For each: the writer (player input, AI layer name, tether/tow, docking, autopilot, cinematic, onboarding, boss, other), which channel it writes (steer, thrust, brake, boost, fire, aim, target), when in the fixed step it runs (system order index if you can find it), and what it overrides.

Method: start from the census file named above for the known versions, then use git grep (never grep -r from the repo root; never git log -S) to find EVERY site, including tests (test/, tests/, src/**/*.test.*) and scripts. Read enough around each site to classify it. Count totals and check your count against a second git grep pattern before you finish.

READ-ONLY: change no tracked file. No game boots, browsers or captures.

Write .devshots/codex/deep-review/callmaps/CALLMAP-SHIP-CONTROL.json shaped {"concept", "totals": {...}, "sites": [{"file", "line", "kind", "what", "replaceWith", "firstHour": true|false}], "groups": [{"name", "files", "count", "note"}], "deleteWhenDone": [{"file", "lines", "why"}]} plus a one-page CALLMAP-SHIP-CONTROL.md summary beside it, and a short RECEIPT.md. "replaceWith" names the one-system call that replaces the site (use the census and research/spec-*.md for the target API; if it does not exist yet, describe it in five words). "firstHour" is true when a player meets the code path in the first hour (title, Swarm rounds 1-5 and the first boss, Adventure start to first dock and mission); index/first-hour-files.json lists sim files executed in early fights.

Changes: none (inventory only).
Number: every call site with file:line, classified, plus totals.
Budget: 150 minutes.
