# RESEARCH-DS-WORLD (read-only research)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; three.js 0.186 WebGL2; sim in a Web Worker at a fixed 60 Hz, deterministic; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md first. src/ is 1.69 million lines that agents accreted by bolting fixes onto old structures; the owner wants the theoretically optimal design for each system, then a port. A whole-repo review is in .devshots/codex/deep-review/ (readers/, census/, journeys/, research/spec-*.md): read what covers your area. You are an INDEPENDENT second opinion to Claude planners: be bold and specific, disagree where you should; your engine review (research/deepseek-engine.md) was excellent, keep that standard. READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep). No game boots, browsers or captures.

Your area: the WORLD and CONTENT systems. The 338 story plants (src/systems/plants), story and campaigns (src/story, src/systems/story.js), missions/contracts/careers (src/systems/missions*.js, src/careers, src/contracts), economy, traffic and NPC jobs (src/systems/economy.js, traffic*.js, npcJobsRuntime.js), factions (src/systems/faction_*.js), law and security (lawSecurity.js 9,300 lines), features (src/features/*), and the data tables (src/data, 220,000 lines). Write the genius spec: content as validated data instead of code per item, one event-driven world-state/quest system that never scans every entity each step, one economy and contract model, how the per-step cost of hundreds of these systems goes to near zero when nothing happens; for each: today (file:line, duplicates), optimal, the port steps with the game working after each, what is deleted, what a first-hour player actually meets (and what can wait), the fastest honest check (node tests, behaviour-lock replays, bench-sim-fight --profile).

Write the result to .devshots/codex/deep-review/research/deepseek-world.md and a short RECEIPT.md.

Changes: none (research only).
Number: one research file covering plants, story, missions, economy, traffic, factions, law, features, data.
Budget: 150 minutes.
