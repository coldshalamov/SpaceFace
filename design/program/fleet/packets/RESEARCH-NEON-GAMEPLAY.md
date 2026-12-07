# RESEARCH-NEON-GAMEPLAY (read-only research)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; three.js 0.186 WebGL2; sim in a Web Worker at a fixed 60 Hz, deterministic; Rapier3d WASM in places; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md first. src/ is 1.69 million lines that agents accreted by bolting fixes onto old structures; the owner wants the theoretically optimal design for each system, then a port. A whole-repo review is being written to .devshots/codex/deep-review/ (readers/, census/, journeys/, research/): skim what is there for your area. You are an INDEPENDENT second opinion to Claude planners: be bold and specific, disagree where you should. READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep). No game boots, browsers or captures.

Your area: GAMEPLAY FEEL, the part the owner calls "wonky": how some guns and powers work or look, how flight and tethers sometimes work, everything. Read the gameplay code (flight model: src/core/flight, src/systems/flightV3.js and siblings; weapons: src/systems/weapons.js, src/combat; powers; the rope/tether and throw: src/systems/tetherGameplay.js, masslineThrow.js, src/combat/massline*; AI: src/ai; Swarm encounters and bosses: src/systems/swarm*, survival*, encounterDirector.js; camera: src/render/camera*.js). Write the genius spec for each as a great action-game designer and engineer would: flight acceleration/turn/response curves and assists; weapon variety, projectile vs hitscan, impact feedback (hitstop, shake/trauma, feedback layering), readability; powers as one ability system; the rope latch/swing/tow/throw as a satisfying physics verb (constraint model, forgiveness windows, momentum); enemy behaviour and telegraphing for crowds; the boss; camera lead and framing. For each: what is wonky today and why (file:line), the optimal design, port steps, what is deleted, and the fastest honest check.

Write the result to .devshots/codex/deep-review/research/neon-gameplay.md and a short RECEIPT.md.

Changes: none (research only).
Number: one research file covering flight, weapons, powers, rope/throw, AI, boss and camera.
Budget: 150 minutes.
