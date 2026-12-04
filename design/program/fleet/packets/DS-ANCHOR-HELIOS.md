# Swarm Anchor occluded field marker; Helios Prime stock packet field count

DeepSeek. Read AGENTS.md first; its rules are mandatory (shared checkout: edit only the files this job needs, never run tree-wide git reset/restore/checkout/stash/clean, never push, commit only by exact paths with `git add -- <paths> && git commit -m "..." -- <paths>`). Every game boot is wrapped in `node scripts/fleet/game-lock.mjs run -- <command>`, and test windows must not steal focus. Judge visible work by opening the frame. Write your receipt (what changed, the before/after frames, commit hash) to the fleet run folder.

Two small defects from design/program/fleet/graphics-asset-review/material-pass/DECEMBER_02_REVIEW.md:
1. Swarm Anchor: the fourth field marker is hidden by a Foundry structure at the widest manual zoom (three of four visible). Find where the Anchor markers are placed (grep src/data and src/render for the Anchor field markers) and move or raise the fourth so all four read at widest zoom without overlapping the arena structure. Prove it with one frame at widest zoom (ui-bench or the Swarm route under the game lock).
2. Helios Prime stock packet reports 88 fields against 70 expected before the packet writer runs. Find the writer and the check, decide which number is right from the code, and fix the wrong side with a focused test.
Commit each separately.
