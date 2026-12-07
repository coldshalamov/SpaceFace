# RESEARCH-NEON-LOOK (read-only look review from stills)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (three.js 0.186 WebGL2, neon-industrial look). Read design/overhaul/01_THE_GAME.md first and your earlier render review .devshots/codex/deep-review/research/neon-render.md.

Shoot stills (seconds, no game boot) and LOOK at them: `node scripts/ui-bench.mjs --list` then `node scripts/ui-bench.mjs --shot=<id>` for the title, loading, flight HUD, pause, map and station screens; `node scripts/engine/world-stills.mjs` (read its header for options) for the world places a player meets in the first hour (Swarm arena, Adventure start, first station, Foundry). Put every PNG under .devshots/codex/deep-review/research/neon-look-png/. Open each image and judge it as an art director against the owner's craft checklist categories Light, Shadows, Materials, Reflections, Sky/air, Camera, Geometry, Interface (the list is .devshots/codex/deep-review/checklist.json): what reads cheap, flat, noisy, unreadable, inconsistent or unfinished; what is good and must be kept. For each problem: the still, what is wrong, why (trace to file:line in src/render or src/ui), and the professional fix.

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep). No full game boots or capture campaigns; stills only. Only one heavy browser job at a time on this machine.

Write .devshots/codex/deep-review/research/neon-look.md and a short RECEIPT.md.

Changes: none (research only).
Number: one verdict per still plus a ranked list of the fifteen worst look problems.
Budget: 120 minutes.
