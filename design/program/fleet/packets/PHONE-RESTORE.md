# PHONE-RESTORE — Continue restores correctly and the title warms only the chosen door

An earlier run was stopped; partial edits may exist. The sim worker restores a save while in menu mode, adding an arrival hold, and the title warms the Swarm door when an Adventure save exists.

Question the idea and the architecture first; replace a bad design instead of polishing it, and say so.
Test only through node scripts/test-kit/own-tree.mjs --own=<your files> -- <cmd>, one at a time. No game boots, no builds, do not commit, never git restore/reset/stash/clean, keep line endings, no parallel subagents.

Changes: src/save/saveSystem.js, src/runtime/laneSimulationService.js, src/render/load/warmPaths.js, their tests
Number: a test through the live route for each, failing before and passing after
Budget: 60 minutes
