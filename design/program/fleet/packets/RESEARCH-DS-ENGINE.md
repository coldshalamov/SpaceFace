# RESEARCH-DS-ENGINE (read-only research)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; three.js 0.186 WebGL2; sim in a Web Worker at a fixed 60 Hz, deterministic; Rapier3d WASM in places; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md first. src/ is 1.69 million lines that agents accreted by bolting fixes onto old structures; the owner wants the theoretically optimal design for each system, then a port. A whole-repo review is being written to .devshots/codex/deep-review/ (readers/, census/, journeys/, research/): skim what is there for your area. You are an INDEPENDENT second opinion to Claude planners: be bold and specific, disagree where you should. READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep). No game boots, browsers or captures.

Your area: the ENGINE core. Read src/core (physics.js, sg02DynamicBodyOwner.js, simLaneMain.js, wholeSimBrowserWorker.js, spatialHash.js, simSnapshot.js, the crowd core), src/runtime, src/main.js, and the frame/clock code (src/render/worldFrame.js, src/systems/worldClock.js). Write the genius spec for: the frame and the one clock (fixed step + interpolation, frame pacing); the worker transport (SharedArrayBuffer ring/table, no stop-and-wait, input latency); entity data layout (structure of arrays / archetype tables, stable ids, pools, allocation-free steps); one spatial grid for every proximity query; deterministic physics and contact; scheduling of the hundreds of per-step systems (only what needs to run, event-driven, time-sliced); WASM/SIMD where it pays; GC-free frames. For each: today (file:line), optimal, how close this codebase can get by porting, the port steps in order with the game working after each, what is deleted, and the fastest honest check (node tests, behaviour-lock replays, bench-sim-fight --profile).

Write the result to .devshots/codex/deep-review/research/deepseek-engine.md and a short RECEIPT.md.

Changes: none (research only).
Number: one research file with today-vs-optimal and ordered port steps for every engine system listed.
Budget: 150 minutes.
