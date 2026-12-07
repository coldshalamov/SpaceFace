# RESEARCH-ZCODE-SCREENS (read-only visual review)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; three.js 0.186 WebGL2; sim in a Web Worker at a fixed 60 Hz, deterministic; Rapier3d WASM in places; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md first. src/ is 1.69 million lines that agents accreted by bolting fixes onto old structures; the owner wants the theoretically optimal design for each system, then a port. A whole-repo review is being written to .devshots/codex/deep-review/ (readers/, census/, journeys/, research/): skim what is there for your area. You are an INDEPENDENT second opinion to Claude planners: be bold and specific, disagree where you should. READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep). No game boots, browsers or captures. (Exception: you MAY run the screen-still tool below; it serves the UI without booting the game.)

Your area: what the first-hour SCREENS look like. Run node scripts/ui-bench.mjs --list to see the shot ids, then shoot the screens a player meets in the first hour (title, settings, pause, flight HUD, Swarm results/debrief, loading, station screens, map) with node scripts/ui-bench.mjs --shot=<id>[,<id>...] (desktop 1920x1080) and the most important ones again with --phone. Open every PNG and judge it as a senior UI/UX designer against the owner's interface checklist: visual hierarchy, gestalt, legibility at distance, consistency, Fitts and Hick, recognition over recall, progressive disclosure, focus states for controller, safe area. For each screen: what looks amateur or broken, what a premium game would do instead, and the concrete change (file:line where you can find it).

Write the result to .devshots/codex/deep-review/research/zcode-screens.md (reference the PNG paths) and a short RECEIPT.md.

Changes: none (review only).
Number: one review covering every first-hour screen, desktop and phone.
Budget: 120 minutes.
