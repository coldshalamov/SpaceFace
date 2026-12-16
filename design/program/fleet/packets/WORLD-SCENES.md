# WORLD-SCENES — finish authored world scenes appearing in their own sectors

An earlier run was stopped mid-review; its edits are uncommitted (git diff HEAD). Goal: authored scenes appear in their own sectors and react to real hits. Finish, attack your own work, and name the replays it moves.

Question the idea and the architecture first; replace a bad design instead of polishing it, and say so.
Test only through node scripts/test-kit/own-tree.mjs --own=<your files> -- <cmd>, one at a time. No game boots, no builds, do not commit, never git restore/reset/stash/clean, keep line endings, no parallel subagents.

Changes: src/systems/plants/, src/systems/foundryHallRuntime.js, their tests
Number: each scene appears in its sector through the live route
Budget: 60 minutes
